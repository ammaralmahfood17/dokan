-- ============================================================================
-- Daily portions come back to the day that counted them
-- 2026-12-27 (audit 2026-12-27, medium batch)
-- ============================================================================
-- `advance_order_status` (the cancel path) and `modify_order_items` (the edit path) both did
-- `stock = stock + quantity` with no date check. `products.stock` is a DAILY count and
-- `stock_day` says which day it belongs to, so cancelling yesterday's order silently topped up
-- today's count — a dish the shop had sold out reappeared as available, and the next day's
-- portions were overstated by a sale that never happened.
--
-- The restore now applies only when the order belongs to the same business day the count is for
-- (a null `stock_day` means the number is not day-scoped, and restores as before).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.advance_order_status(p_order_id uuid, p_expected_status text, p_new_status text, p_caller_user_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_project_id uuid;
  v_current_status public.order_status;
  v_caller uuid;
  v_event text;
  v_rec record;
  v_qty integer;
  v_after numeric(14,3);
BEGIN
  SELECT project_id, status
    INTO v_project_id, v_current_status
    FROM public.orders
   WHERE id = p_order_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order not found' USING ERRCODE = 'P0002';
  END IF;

  v_caller := auth.uid();
  IF v_caller IS NULL AND auth.role() = 'service_role' THEN
    v_caller := p_caller_user_id;
  END IF;
  IF v_caller IS NULL OR NOT public.is_project_member_for(v_caller, v_project_id) THEN
    RAISE EXCEPTION 'not authorized for this project' USING ERRCODE = '42501';
  END IF;
  IF v_current_status::text <> p_expected_status THEN
    RAISE EXCEPTION 'STALE_STATUS: order state changed on another device'
      USING ERRCODE = 'P0001';
  END IF;
  IF NOT (
    (v_current_status = 'pending' AND p_new_status IN ('preparing', 'cancelled'))
    OR (v_current_status = 'preparing' AND p_new_status IN ('ready', 'cancelled'))
    OR (v_current_status = 'ready' AND p_new_status IN ('delivered', 'cancelled'))
    -- 2026-12-05: the cashier-mistake edge. Guarded immediately below.
    OR (v_current_status = 'delivered' AND p_new_status = 'cancelled')
  ) THEN
    RAISE EXCEPTION 'INVALID_TRANSITION: % -> %', v_current_status, p_new_status
      USING ERRCODE = '22023';
  END IF;

  -- A delivered sale has been handed to the customer and is usually already
  -- paid (POS marks it paid at creation), so voiding one is a MONEY correction:
  -- owner/manager only. It is still recorded in order_audit_logs like any other
  -- cancellation, and a cancelled order is excluded from every Z-report bucket.
  IF v_current_status = 'delivered' AND p_new_status = 'cancelled' THEN
    IF NOT public.has_project_role_for(v_caller, v_project_id, ARRAY['owner', 'manager']::text[]) THEN
      RAISE EXCEPTION 'VOID_REQUIRES_MANAGER' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.orders
     SET status = p_new_status::public.order_status
   WHERE id = p_order_id;

  IF p_new_status IN ('preparing', 'ready') THEN
    UPDATE public.order_items
       SET status = p_new_status
     WHERE order_id = p_order_id;
  END IF;

  IF p_new_status = 'cancelled' THEN
    -- Restore the original portion-based stock, if the merchant uses it.
    FOR v_rec IN
      SELECT oi.product_id, sum(oi.quantity)::integer AS quantity
        FROM public.order_items oi
       WHERE oi.order_id = p_order_id
         AND oi.product_id IS NOT NULL
         AND oi.portion_stock_deducted
       GROUP BY oi.product_id
       ORDER BY oi.product_id
    LOOP
      UPDATE public.products
         SET stock = stock + v_rec.quantity
       WHERE id = v_rec.product_id AND stock IS NOT NULL
         -- Audit 2026-12-27: a daily portion belongs to the day it was counted. Cancelling or
         -- editing yesterday's order used to add those portions to TODAY's count, so a product
         -- the shop had already sold out showed stock again. Restore only within the same
         -- business day; a null stock_day means the count is not day-scoped.
         AND (stock_day IS NULL
              OR stock_day = (SELECT o.business_date FROM public.orders o WHERE o.id = p_order_id));
    END LOOP;

    -- Recipe quantities are taken from the immutable consume movements, not
    -- the current recipe, so editing a recipe after an order cannot over-credit.
    -- NET of every consumption movement, not just the original 'consume' rows:
    -- an order edited from 2 to 1 has consume -0.400 + adjustment +0.200, so
    -- restoring from 'consume' alone credited 0.400 back for 0.200 consumed and
    -- inflated the shelf on every edit-then-cancel (and the reverse edit left it
    -- permanently short). HAVING > 0 skips ingredients whose net is already zero.
    FOR v_rec IN
      SELECT ingredient_id, sum(-quantity_delta) AS quantity, unit
        FROM public.inventory_movements
       WHERE order_id = p_order_id AND movement_type IN ('consume', 'adjustment')
       GROUP BY ingredient_id, unit
      HAVING sum(-quantity_delta) > 0
       ORDER BY ingredient_id
    LOOP
      UPDATE public.ingredients
         SET quantity_on_hand = quantity_on_hand + v_rec.quantity
       WHERE id = v_rec.ingredient_id
       RETURNING quantity_on_hand INTO v_after;

      INSERT INTO public.inventory_movements (
        project_id, ingredient_id, order_id, movement_type,
        quantity_delta, stock_after, unit, actor_user_id
      ) VALUES (
        v_project_id, v_rec.ingredient_id, p_order_id, 'restore',
        v_rec.quantity, v_after, v_rec.unit, v_caller
      );
    END LOOP;
  END IF;

  v_event := CASE WHEN p_new_status = 'cancelled' THEN 'cancelled' ELSE 'status_changed' END;
  INSERT INTO public.order_audit_logs (
    order_id, project_id, event, old_status, new_status, actor_user_id, metadata
  ) VALUES (
    p_order_id, v_project_id, v_event, v_current_status::text, p_new_status,
    v_caller, jsonb_build_object('source', 'advance_order_status')
  );

  RETURN jsonb_build_object(
    'id', p_order_id,
    'old_status', v_current_status,
    'status', p_new_status
  );
END
$function$;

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

revoke all on function public.advance_order_status(uuid, text, text, uuid) from public, anon;
grant execute on function public.advance_order_status(uuid, text, text, uuid) to authenticated, service_role;

revoke all on function public.modify_order_items(uuid, jsonb, uuid) from public, anon;
grant execute on function public.modify_order_items(uuid, jsonb, uuid) to authenticated, service_role;
