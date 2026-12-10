-- ============================================================================
-- Phase 4b — splitting a bill: one table, two checks
-- 2026-12-10 · pending approval
-- ============================================================================
-- A table of four asks for two bills. Today the only path is to cancel and
-- re-enter, which throws away the kitchen's view of an order that is already
-- being cooked.
--
-- The model is the smallest one that reuses every existing money rule: a split
-- is a NEW order that owns the moved lines, not a payment concept. It has its
-- own order_number (the daily sequence the counter already calls out), it is
-- settled by `settle_order_payments` / `mark_order_paid` like any other order,
-- and it can be cancelled and refunded with the same paths.
--
-- Deliberately NOT here (they need a dine-in workflow the POS does not have yet):
--   • courses and course firing — a second course requires adding dishes to an
--     open order mid-meal, and no screen does that today. Building the course
--     tables now would be a feature nothing can reach.
--   • merging splits back together.
--
-- SAFETY RAILS, each one learned from a real refund/stock bug in this repo:
--   • a PAID order cannot be split (money already collected would have no owner),
--   • a line the kitchen already holds cannot MOVE (its ticket line points at the
--     source; moving the order line would orphan a docket a cook is holding),
--   • the source must keep at least one line,
--   • stock is NOT re-deducted (the portions never moved, only the owner), but the
--     ingredient LEDGER moves with the lines so a later cancel returns exactly
--     what that check consumed.
-- ============================================================================

create or replace function public.split_order(
  p_order_id uuid,
  p_items jsonb,
  p_caller_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  -- Service-role callers (the POS route) carry no `sub`, so the subject may be passed
  -- explicitly; it is trusted ONLY behind the service-role claim.
  v_caller  uuid := coalesce(auth.uid(), case when auth.role() = 'service_role' then p_caller_user_id end);
  v_order   public.orders;
  v_new_id  uuid;
  v_new_no  integer;
  v_line    public.order_items;
  v_rec     record;
  v_moved   integer := 0;
  v_source_total numeric(14,3);
  v_new_total    numeric(14,3) := 0;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_caller is null or not public.is_project_member_for(v_caller, v_order.project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;
  if v_order.paid_at is not null then
    raise exception 'PAID_ORDER_NOT_EDITABLE' using errcode = '22023';
  end if;
  if v_order.status in ('delivered', 'cancelled') then
    raise exception 'ORDER_NOT_EDITABLE' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'NOTHING_TO_SPLIT' using errcode = '22023';
  end if;

  -- ---- 1. Validate every line before writing anything -------------------------
  for v_rec in
    select * from jsonb_to_recordset(p_items) as x(order_item_id uuid, quantity integer)
  loop
    if v_rec.order_item_id is null or coalesce(v_rec.quantity, 0) < 1 then
      raise exception 'INVALID_QUANTITY' using errcode = '22023';
    end if;

    select * into v_line
      from public.order_items
     where id = v_rec.order_item_id and order_id = p_order_id;
    if not found then
      raise exception 'ITEM_NOT_IN_ORDER' using errcode = '22023';
    end if;
    if v_rec.quantity > v_line.quantity then
      raise exception 'QUANTITY_TOO_LARGE' using errcode = '22023';
    end if;
    if exists (
      select 1 from public.kitchen_ticket_items ti
       where ti.order_item_id = v_line.id and ti.state <> 'void'
    ) then
      raise exception 'ITEM_ALREADY_FIRED' using errcode = '22023';
    end if;
    v_moved := v_moved + v_rec.quantity;
  end loop;

  -- The source must survive the split: an order with no lines is a total of 0 that no
  -- screen can interpret (and `orders_total_amount` only checks >= 0).
  if (
    select coalesce(sum(quantity), 0) from public.order_items where order_id = p_order_id
  ) - v_moved < 1 then
    raise exception 'ORDER_EMPTY' using errcode = '22023';
  end if;

  -- ---- 2. The new check -------------------------------------------------------
  insert into public.orders
    (project_id, table_id, session_id, type, service_type, status,
     total_amount, order_number, source)
  values
    (v_order.project_id, v_order.table_id, v_order.session_id, v_order.type,
     v_order.service_type, 'pending', 0,
     public.next_order_number(v_order.project_id), 'pos')
  returning id, order_number into v_new_id, v_new_no;

  -- ---- 3. Move the lines ------------------------------------------------------
  -- `portion_stock_deducted` travels with the line and the shelf is NOT touched: the
  -- portions were deducted when the source order was created and they are still being
  -- sold, just on a different check. The flag is what makes a later cancel of EITHER
  -- order return the right count.
  for v_rec in
    select * from jsonb_to_recordset(p_items) as x(order_item_id uuid, quantity integer)
  loop
    select * into v_line from public.order_items where id = v_rec.order_item_id;

    insert into public.order_items
      (order_id, product_id, product_name, quantity, unit_price, addons, notes,
       status, portion_stock_deducted)
    values
      (v_new_id, v_line.product_id, v_line.product_name, v_rec.quantity,
       v_line.unit_price, v_line.addons, v_line.notes, 'pending',
       v_line.portion_stock_deducted);

    v_new_total := v_new_total + (v_line.unit_price * v_rec.quantity);

    -- `order_items_quantity_check1` refuses a 0 line, so a fully-moved line is deleted
    -- rather than decremented to zero and then deleted.
    if v_rec.quantity = v_line.quantity then
      delete from public.order_items where id = v_line.id;
    else
      update public.order_items
         set quantity = quantity - v_rec.quantity
       where id = v_line.id;
    end if;
  end loop;

  -- ---- 4. The ingredient ledger moves with the food ---------------------------
  -- Nothing is consumed twice: the new check gets a 'consume' row and the source gets
  -- an equal 'adjustment'. The stock itself does not change. Without this pair,
  -- cancelling the source would return ingredients the split is still holding.
  for v_rec in
    select pi.ingredient_id,
           sum(pi.quantity_per_product * x.quantity)::numeric(14,3) as moved
      from jsonb_to_recordset(p_items) as x(order_item_id uuid, quantity integer)
      join public.order_items oi on oi.id = x.order_item_id
      join public.product_ingredients pi
        on pi.product_id = oi.product_id and pi.project_id = v_order.project_id
     group by pi.ingredient_id
  loop
    continue when v_rec.moved = 0;

    insert into public.inventory_movements
      (project_id, ingredient_id, order_id, movement_type,
       quantity_delta, stock_after, unit, notes, actor_user_id)
    select v_order.project_id, v_rec.ingredient_id, v_new_id, 'consume',
           -v_rec.moved, i.quantity_on_hand, i.unit, 'تقسيم فاتورة', v_caller
      from public.ingredients i where i.id = v_rec.ingredient_id;

    insert into public.inventory_movements
      (project_id, ingredient_id, order_id, movement_type,
       quantity_delta, stock_after, unit, notes, actor_user_id)
    select v_order.project_id, v_rec.ingredient_id, p_order_id, 'adjustment',
           v_rec.moved, i.quantity_on_hand, i.unit, 'تقسيم فاتورة', v_caller
      from public.ingredients i where i.id = v_rec.ingredient_id;
  end loop;

  -- ---- 5. Totals and the audit trail -----------------------------------------
  select coalesce(sum(unit_price * quantity), 0)::numeric(14,3)
    into v_source_total
    from public.order_items where order_id = p_order_id;

  -- `orders_protect_amounts` refuses a total_amount write unless this flag is on —
  -- the same handshake `modify_order_items` uses. The order_number is never touched.
  perform set_config('dokan.modifying_order', 'on', true);
  update public.orders set total_amount = v_new_total where id = v_new_id;
  update public.orders set total_amount = v_source_total where id = p_order_id;
  perform set_config('dokan.modifying_order', '', true);

  insert into public.order_audit_logs
    (order_id, project_id, event, old_status, new_status, actor_user_id, metadata)
  values
    (p_order_id, v_order.project_id, 'modified', v_order.status::text, v_order.status::text,
     v_caller, jsonb_build_object('split_to', v_new_id, 'moved', v_moved)),
    (v_new_id, v_order.project_id, 'created', null, 'pending',
     v_caller, jsonb_build_object('split_from', p_order_id));

  return jsonb_build_object(
    'id', v_new_id,
    'order_number', v_new_no,
    'total_amount', v_new_total,
    'source_total', v_source_total
  );
end;
$function$;

revoke all on function public.split_order(uuid, jsonb, uuid) from public, anon;
grant execute on function public.split_order(uuid, jsonb, uuid) to authenticated, service_role;
