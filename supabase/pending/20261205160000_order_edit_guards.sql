-- ============================================================================
-- Order edits: no empty orders, no silent un-collection on a paid order
-- 2026-12-05
-- ============================================================================
-- WHY. Two holes in modify_order_items:
--   1. quantity <= 0 deletes the line, with no "at least one line" guard, so an
--      order could become empty with total_amount = 0 while the CHECK (> = 0)
--      still passed.
--   2. paid_at was read into v_paid and then never used. Reducing a paid order
--      rewrote total_amount below the money already collected and returned
--      payment_owed = 0 — the over-payment was recorded nowhere.
--
-- Both now raise and roll the whole edit back (stock restore included). A paid
-- order is corrected by voiding it (delivered -> cancelled, owner/manager) or by
-- a refund, not by editing history.
--
-- Body is the LIVE definition (pg_get_functiondef, 2026-12-05) plus the two
-- guards; `create or replace` keeps the existing ACL untouched.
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

  -- Restore the portion stock this order took, then re-consume after the edits — the net effect
  -- is the quantity delta, computed inside one transaction.
  for v_rec in
    select product_id, quantity
      from public.order_items
     where order_id = p_order_id and portion_stock_deducted
  loop
    update public.products
       set stock = stock + v_rec.quantity
     where id = v_rec.product_id and stock is not null;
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

  for v_rec in
    select product_id, quantity
      from public.order_items
     where order_id = p_order_id and portion_stock_deducted
  loop
    update public.products
       set stock = stock - v_rec.quantity
     where id = v_rec.product_id and stock is not null;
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