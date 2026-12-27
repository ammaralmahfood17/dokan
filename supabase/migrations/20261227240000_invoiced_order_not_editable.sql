-- ============================================================================
-- An invoiced order is not editable
-- 2026-12-27 (audit 2026-12-27, medium batch)
-- ============================================================================
-- `modify_order_items` and `split_order` both refused paid and delivered orders but never looked
-- at `invoices`. Splitting an order that already carries a fiscal invoice produced two orders
-- whose totals cannot add up to the one document the tax authority has: the invoice payload is
-- frozen at issue, its number is reported, and the order behind it had moved.
--
-- Both paths now refuse while a non-void invoice exists for the order. Voiding is the documented
-- way out, and `issue_invoice` already refuses a second document for the same order.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.modify_order_items(p_order_id uuid, p_items jsonb, p_caller_user_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_project_id uuid;
  v_status public.order_status;
  v_old_total numeric(14,3);
  v_new_total numeric(14,3);
  v_caller uuid := coalesce(auth.uid(), p_caller_user_id);
  v_rec record;
  v_qty integer;
  v_paid bool;
  v_old_recipe jsonb;
  v_new_recipe jsonb;
  v_key text;
  v_delta numeric(14,3);
  v_stock numeric(14,3);
  v_name text;
  v_unit text;
  v_daily boolean;
  v_stock_day date;
  v_after numeric(14,3);
begin
  if v_caller is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select project_id, status, total_amount, paid_at is not null
    into v_project_id, v_status, v_old_total, v_paid
    from public.orders
   where id = p_order_id
   for update;
  if not found then
    raise exception 'order not found' using errcode = 'P0002';
  end if;

  if not public.is_project_member_for(v_caller, v_project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;
  if v_status in ('delivered', 'cancelled') then
    raise exception 'ORDER_NOT_EDITABLE' using errcode = '22023';
  end if;
  -- Audit 2026-12-27: a fiscal invoice is an immutable document — its number is reported and its
  -- payload is frozen. Editing or splitting an invoiced order left the invoice describing lines
  -- that no longer exist, which is a tax problem, not a UI one. Void first, edit second.
  if exists (
    select 1 from public.invoices i
     where i.order_id = p_order_id and coalesce(i.status, 'issued') <> 'void'
  ) then
    raise exception 'ORDER_HAS_INVOICE' using errcode = '22023';
  end if;


  -- #11: recipes are consumed once, at creation, and were never touched again —
  -- raising 2 -> 4 in the kitchen left the extra 2 units of every ingredient
  -- unaccounted for, and lowering 4 -> 2 silently kept them consumed. Snapshot
  -- the recipe cost of the lines as they stand here; reconcile after the edits.
  select coalesce(jsonb_object_agg(s.ingredient_id::text, s.needed), '{}'::jsonb)
    into v_old_recipe
    from (
      select pi.ingredient_id,
             sum(pi.quantity_per_product * oi.quantity)::numeric(14,3) as needed
        from public.order_items oi
        join public.product_ingredients pi
          on pi.product_id = oi.product_id
         and pi.project_id = v_project_id
       where oi.order_id = p_order_id
       group by pi.ingredient_id
    ) s;

  -- Restore the portion stock this order took, then re-consume after the edits — the net effect
  -- is the quantity delta, computed inside one transaction.
  for v_rec in
    select product_id, quantity
      from public.order_items
     where order_id = p_order_id and portion_stock_deducted
  loop
    update public.products
       set stock = stock + v_rec.quantity
     where id = v_rec.product_id and stock is not null
       -- Same rule as advance_order_status: portions return to the day that counted them, and
       -- editing yesterday's order must not inflate today's (audit 2026-12-27).
       and (stock_day is null
            or stock_day = (select o.business_date from public.orders o where o.id = p_order_id));
  end loop;

  -- Apply the edits. quantity <= 0 removes the line; a line the caller does not mention is kept.
  for v_rec in select * from jsonb_array_elements(p_items)
  loop
    if (v_rec.value->>'order_item_id') is null then
      continue;
    end if;
    v_qty := coalesce((v_rec.value->>'quantity')::int, 0);
    if v_qty <= 0 then
      delete from public.order_items
       where id = (v_rec.value->>'order_item_id')::uuid and order_id = p_order_id;
    else
      update public.order_items
         set quantity = least(greatest(v_qty, 1), 99)
       where id = (v_rec.value->>'order_item_id')::uuid and order_id = p_order_id;
    end if;
  end loop;

  -- Aggregated per product and CHECKED: this loop used to subtract blindly, so
  -- raising a line past the portions left in the fridge drove stock negative —
  -- a number the products screen then shows as available. Same refusal as the
  -- create path, so the kitchen sees one message whichever way it oversells.
  for v_rec in
    select product_id, sum(quantity)::int as quantity
      from public.order_items
     where order_id = p_order_id and portion_stock_deducted
     group by product_id
     order by product_id
  loop
    select p.stock, p.name, p.daily_stock, p.stock_day into v_stock, v_name, v_daily, v_stock_day
      from public.products p
     where p.id = v_rec.product_id
     for update;
    -- Daily portions: yesterday's count is not today's stock.
    if v_daily and (
         v_stock is null
         or v_stock_day is distinct from public.business_date(v_project_id)
       ) then
      v_stock := 0;
    end if;
    if v_stock is not null then
      if v_stock < v_rec.quantity then
        raise exception 'OUT_OF_STOCK: % (باقي %)', v_name, v_stock
          using errcode = 'P0001';
      end if;
      update public.products
         set stock = stock - v_rec.quantity
       where id = v_rec.product_id;
    end if;
  end loop;

  select coalesce(sum(unit_price * quantity), 0)::numeric(14,3)
    into v_new_total
    from public.order_items
   where order_id = p_order_id;

  -- An order must keep at least one line. Deleting every line produced a real
  -- order with total 0 that no surface can interpret (and orders_total_amount
  -- only checks >= 0, so the database accepted it).
  if not exists (select 1 from public.order_items where order_id = p_order_id) then
    raise exception 'ORDER_EMPTY' using errcode = '22023';
  end if;

  -- A PAID order is not editable. Lowering its total left money collected that
  -- no record accounts for: payment_owed only ever reports what is still OWED,
  -- so an over-collection vanished silently (2 units removed from a paid 5.000
  -- order ⇒ total 3.000, paid_at set, 2.000 recorded nowhere).
  if v_paid and v_new_total <> v_old_total then
    raise exception 'PAID_ORDER_NOT_EDITABLE' using errcode = '22023';
  end if;

  -- Ingredient reconciliation: same aggregate as the snapshot, now over the
  -- edited lines. Only the DIFFERENCE moves, so an unchanged order touches no
  -- stock at all. Reducing an order returns ingredients (delta < 0 → stock up);
  -- increasing it consumes them and refuses when they are short, with the same
  -- error code the create path raises so the UI says the same thing.
  select coalesce(jsonb_object_agg(s.ingredient_id::text, s.needed), '{}'::jsonb)
    into v_new_recipe
    from (
      select pi.ingredient_id,
             sum(pi.quantity_per_product * oi.quantity)::numeric(14,3) as needed
        from public.order_items oi
        join public.product_ingredients pi
          on pi.product_id = oi.product_id
         and pi.project_id = v_project_id
       where oi.order_id = p_order_id
       group by pi.ingredient_id
    ) s;

  for v_key in
    select k from (
      select jsonb_object_keys(v_old_recipe) as k
      union
      select jsonb_object_keys(v_new_recipe) as k
    ) u
    order by k
  loop
    v_delta := coalesce((v_new_recipe ->> v_key)::numeric, 0)
             - coalesce((v_old_recipe ->> v_key)::numeric, 0);
    continue when v_delta = 0;

    select i.quantity_on_hand, i.name, i.unit
      into v_stock, v_name, v_unit
      from public.ingredients i
     where i.id = v_key::uuid
       and i.project_id = v_project_id
     for update;
    -- The recipe row disappeared between the two snapshots: nothing to reconcile.
    if not found then
      continue;
    end if;

    if v_delta > 0 and v_stock < v_delta then
      raise exception 'OUT_OF_INGREDIENT_STOCK: % (باقي % %)',
        v_name, v_stock, v_unit using errcode = 'P0001';
    end if;

    update public.ingredients
       set quantity_on_hand = quantity_on_hand - v_delta
     where id = v_key::uuid
     returning quantity_on_hand into v_after;

    -- 'adjustment', not 'consume': a second consume row for the same
    -- (order, ingredient) violates inventory_movements_order_once_idx. The
    -- adjustment type also allows either sign, which a correction needs.
    insert into public.inventory_movements
      (project_id, ingredient_id, order_id, movement_type,
       quantity_delta, stock_after, unit, notes, actor_user_id)
    values
      (v_project_id, v_key::uuid, p_order_id, 'adjustment',
       -v_delta, v_after, v_unit, 'تعديل كمية الطلب', v_caller);
  end loop;

  perform set_config('dokan.modifying_order', 'on', true);
  update public.orders set total_amount = v_new_total where id = p_order_id;
  perform set_config('dokan.modifying_order', '', true);

  insert into public.order_audit_logs
    (order_id, project_id, event, old_status, new_status, actor_user_id, metadata)
  values
    (p_order_id, v_project_id, 'modified', v_status::text, v_status::text, v_caller,
     jsonb_build_object('old_total', v_old_total, 'new_total', v_new_total));

  return jsonb_build_object(
    'id', p_order_id,
    'total_amount', v_new_total,
    'old_total', v_old_total,
    'payment_owed', case when v_paid and v_new_total > v_old_total then v_new_total - v_old_total else 0 end
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.split_order(p_order_id uuid, p_items jsonb, p_caller_user_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  v_split   jsonb;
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
  -- Audit 2026-12-27: a fiscal invoice is an immutable document — its number is reported and its
  -- payload is frozen. Editing or splitting an invoiced order left the invoice describing lines
  -- that no longer exist, which is a tax problem, not a UI one. Void first, edit second.
  if exists (
    select 1 from public.invoices i
     where i.order_id = p_order_id and coalesce(i.status, 'issued') <> 'void'
  ) then
    raise exception 'ORDER_HAS_INVOICE' using errcode = '22023';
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

  -- ---- 2b. Snapshot the split for the ingredient pass --------
  -- Audit 2026-12-27 §4: this pass used to run AFTER the loop below had moved or deleted
  -- the source lines, so a fully-moved line matched no row and its ingredients were neither
  -- consumed by the new check nor released by the source — cancelling the source then
  -- returned ingredients the split was still holding. Snapshot the split while the rows exist.
  select coalesce(jsonb_agg(jsonb_build_object(
           'order_item_id', oi.id, 'product_id', oi.product_id, 'quantity', x.quantity)), '[]'::jsonb)
    into v_split
    from jsonb_to_recordset(p_items) as x(order_item_id uuid, quantity integer)
    join public.order_items oi on oi.id = x.order_item_id and oi.order_id = v_order.id;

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
      from jsonb_to_recordset(v_split) as x(order_item_id uuid, product_id uuid, quantity integer)
      join public.product_ingredients pi
        on pi.product_id = x.product_id and pi.project_id = v_order.project_id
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

revoke all on function public.modify_order_items(uuid, jsonb, uuid) from public, anon;
grant execute on function public.modify_order_items(uuid, jsonb, uuid) to authenticated, service_role;

revoke all on function public.split_order(uuid, jsonb, uuid) from public, anon;
grant execute on function public.split_order(uuid, jsonb, uuid) to authenticated, service_role;
