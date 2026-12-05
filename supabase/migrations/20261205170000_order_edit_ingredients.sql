-- ============================================================================
-- Editing an order reconciles the ingredients it consumes
-- 2026-12-05
-- ============================================================================
-- WHY. create_order_transactional consumes every recipe line once, when the
-- order is created. modify_order_items then changed quantities and the total and
-- never touched the stock: raising 2 -> 4 in the kitchen left 2 units of every
-- ingredient unaccounted for, and lowering 4 -> 2 kept them consumed. The
-- inventory drifted from reality with every edit, which is exactly the number a
-- café orders its supplies on.
--
-- This migration re-creates modify_order_items with:
--   * a snapshot of the recipe cost before the edit and after it;
--   * one UPDATE per ingredient whose requirement changed — delta only, so an
--     order edited without a quantity change touches nothing;
--   * the same OUT_OF_INGREDIENT_STOCK error the create path raises when an
--     increase cannot be covered;
--   * an 'adjustment' movement per change (the 'consume' rows are unique per
--     order+ingredient and already written at creation).
-- The two guards added by 20261205160000 (ORDER_EMPTY, PAID_ORDER_NOT_EDITABLE)
-- and the portion-stock restore/re-consume are preserved verbatim.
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
revoke all on function public.modify_order_items(uuid, jsonb, uuid) from public, anon;
grant execute on function public.modify_order_items(uuid, jsonb, uuid) to authenticated, service_role;
