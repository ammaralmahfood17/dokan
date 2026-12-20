-- 20261216235000_daily_portions_and_transfer.sql
-- ============================================================================
-- 1. Daily portions — a limited dish whose number is entered every day and is
--    «what is left TODAY» (estikana: الشعيرية / البسبوسة).
--      * products.daily_stock — the product is counted per business day.
--      * products.stock_day   — the business day the `stock` number belongs to.
--    A daily product whose stock_day is not today's business_date is sold out
--    until staff enter today's number; only the consumption checks need this
--    rule, the read surfaces normalise stock in the app.
-- 2. transfer_table_session — move an open table session to another table, or
--    merge it into the target's open session (customer changed tables).
-- ============================================================================

alter table public.products
  add column if not exists daily_stock boolean not null default false,
  add column if not exists stock_day date;

comment on column public.products.daily_stock is
  'Counted per business day: stock is what is left TODAY, entered by staff.';
comment on column public.products.stock_day is
  'Business day the stock number belongs to (daily_stock products only).';

-- The public menu normalises daily stock against the shop's current business
-- date, which needs the rollover hour. `anon` reads projects through a
-- column-scoped grant (0006); the hour is not sensitive, add it there so the
-- menu can tell yesterday's count from today's without a definer RPC.
grant select (day_end_hour) on public.projects to anon;

-- Bulk daily count entry: one save from the «كميات اليوم» sheet.
create or replace function public.set_daily_portions(p_project_id uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_day date;
  v_rec record;
  v_updated integer := 0;
begin
  if auth.uid() is null or not public.has_project_role(p_project_id, array['owner','manager']::text[]) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'INVALID_LINE' using errcode = 'P0001';
  end if;
  v_day := public.business_date(p_project_id);
  for v_rec in select value from jsonb_array_elements(p_items) loop
    if coalesce(v_rec.value ->> 'product_id', '') !~
       '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'INVALID_LINE' using errcode = 'P0001';
    end if;
    if coalesce(v_rec.value ->> 'quantity', '') !~ '^[0-9]{1,4}$' then
      raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
    end if;
    update public.products
       set stock = (v_rec.value ->> 'quantity')::integer,
           stock_day = v_day
     where id = (v_rec.value ->> 'product_id')::uuid
       and project_id = p_project_id
       and daily_stock;
    if not found then
      raise exception 'PRODUCT_NOT_FOUND' using errcode = 'P0001';
    end if;
    v_updated := v_updated + 1;
  end loop;
  return jsonb_build_object('updated', v_updated, 'business_date', v_day);
end;
$function$;

revoke all on function public.set_daily_portions(uuid, jsonb) from public;
grant execute on function public.set_daily_portions(uuid, jsonb) to authenticated;

-- Toggle «كمية يومية» after upsert_product_with_options (same follow-up pattern
-- as kitchen_station_id: that RPC has a fixed argument list). Turning it on
-- stamps today's business day onto an existing stock so the number is usable
-- immediately; turning it off drops stock_day.
create or replace function public.set_product_daily_stock(p_product_id uuid, p_daily boolean)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_project uuid;
  v_row public.products%rowtype;
begin
  select project_id into v_project from public.products where id = p_product_id;
  if not found then
    raise exception 'PRODUCT_NOT_FOUND' using errcode = 'P0001';
  end if;
  if auth.uid() is null or not public.has_project_role(v_project, array['owner','manager']::text[]) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  update public.products
     set daily_stock = coalesce(p_daily, false),
         stock_day = case
           when coalesce(p_daily, false) and stock is not null
             then public.business_date(v_project)
           else null
         end
   where id = p_product_id
   returning * into v_row;
  return jsonb_build_object(
    'id', v_row.id,
    'daily_stock', v_row.daily_stock,
    'stock', v_row.stock,
    'stock_day', v_row.stock_day
  );
end;
$function$;

revoke all on function public.set_product_daily_stock(uuid, boolean) from public;
grant execute on function public.set_product_daily_stock(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- create_order_transactional: daily products read as sold out once their
-- stock_day is not the current business day.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_transactional(p_project_id uuid, p_type text, p_status text, p_total_amount numeric, p_order_number integer, p_items jsonb, p_table_id uuid DEFAULT NULL::uuid, p_notes text DEFAULT NULL::text, p_caller_user_id uuid DEFAULT NULL::uuid, p_client_request_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order_id uuid;
  v_order_number integer;
  v_caller uuid;
  v_existing public.orders%ROWTYPE;
  v_dec integer;
  v_rec record;
  v_prod_id uuid;
  v_prod_price numeric;
  v_prod_avail boolean;
  v_prod_project uuid;
  v_prod_name text;
  v_prod_stock integer;
  v_prod_daily boolean;
  v_prod_stock_day date;
  v_qty integer;
  v_option_ids uuid[];
  v_option_found integer;
  v_option_total numeric;
  v_options_json jsonb;
  v_unit numeric;
  v_total numeric := 0;
  v_lines jsonb := '[]'::jsonb;
  v_line jsonb;
  v_stock numeric(14,3);
  v_after numeric(14,3);
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL AND auth.role() = 'service_role' THEN
    v_caller := p_caller_user_id;
  END IF;
  IF v_caller IS NOT NULL
     AND NOT public.is_project_member_for(v_caller, p_project_id) THEN
    RAISE EXCEPTION 'not authorized for this project' USING ERRCODE = '42501';
  END IF;

  IF p_client_request_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(
      hashtext(p_project_id::text),
      hashtext(p_client_request_id::text)
    );
    SELECT * INTO v_existing
      FROM public.orders
     WHERE project_id = p_project_id
       AND client_request_id = p_client_request_id;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'id', v_existing.id,
        'status', v_existing.status,
        'total_amount', v_existing.total_amount,
        'order_number', v_existing.order_number,
        'replayed', true
      );
    END IF;
  END IF;

  SELECT CASE WHEN upper(coalesce(currency, '')) IN ('BHD', 'KWD', 'OMR')
    THEN 3 ELSE 2 END
    INTO v_dec
    FROM public.projects
   WHERE id = p_project_id;
  IF v_dec IS NULL THEN
    RAISE EXCEPTION 'PROJECT_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'EMPTY_CART' USING ERRCODE = 'P0001';
  END IF;

  -- Reprice against the current catalog. FOR UPDATE both preserves portion
  -- stock safety and serializes recipe edits for every product in the cart.
  FOR v_rec IN
    SELECT e.value AS item, e.ord
      FROM jsonb_array_elements(p_items) WITH ORDINALITY AS e(value, ord)
     ORDER BY e.value ->> 'product_id'
  LOOP
    IF coalesce(v_rec.item ->> 'product_id', '') !~
       '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
      RAISE EXCEPTION 'INVALID_LINE' USING ERRCODE = 'P0001';
    END IF;
    v_prod_id := (v_rec.item ->> 'product_id')::uuid;
    IF coalesce(v_rec.item ->> 'quantity', '') !~ '^[0-9]{1,3}$' THEN
      RAISE EXCEPTION 'INVALID_LINE' USING ERRCODE = 'P0001';
    END IF;
    v_qty := (v_rec.item ->> 'quantity')::integer;
    IF v_qty <= 0 OR v_qty > 99 THEN
      RAISE EXCEPTION 'INVALID_LINE' USING ERRCODE = 'P0001';
    END IF;

    SELECT p.price, p.is_available, p.project_id, p.name, p.stock
      INTO v_prod_price, v_prod_avail, v_prod_project, v_prod_name, v_prod_stock
      FROM public.products p
     WHERE p.id = v_prod_id
     FOR UPDATE;
    IF NOT FOUND OR v_prod_project IS DISTINCT FROM p_project_id THEN
      RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE = 'P0001';
    END IF;
    IF NOT v_prod_avail THEN
      RAISE EXCEPTION 'ITEM_UNAVAILABLE: %', v_prod_name USING ERRCODE = 'P0001';
    END IF;

    v_option_ids := array(
      SELECT (e ->> 'id')::uuid
        FROM jsonb_array_elements(coalesce(v_rec.item -> 'addons', '[]'::jsonb)) e
       WHERE coalesce(e ->> 'id', '') ~
         '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    );
    IF v_option_ids IS NULL OR array_length(v_option_ids, 1) IS NULL THEN
      v_option_total := 0;
      v_options_json := '[]'::jsonb;
    ELSE
      SELECT coalesce(sum(round(c.price, v_dec)), 0), count(*)
        INTO v_option_total, v_option_found
        FROM public.option_choices c
        JOIN public.option_groups g ON g.id = c.group_id
       WHERE c.id = ANY(v_option_ids)
         AND g.product_id = v_prod_id
         AND c.is_available;
      IF v_option_found <> array_length(v_option_ids, 1) THEN
        RAISE EXCEPTION 'OPTION_UNAVAILABLE' USING ERRCODE = 'P0001';
      END IF;

      IF EXISTS (
        SELECT 1
          FROM public.option_groups g
          JOIN public.option_choices c
            ON c.group_id = g.id AND c.is_available
         WHERE g.product_id = v_prod_id
         GROUP BY g.id, g.min_select, g.max_select
        HAVING count(*) FILTER (WHERE c.id = ANY(v_option_ids))
                 < least(g.min_select, count(*))
            OR count(*) FILTER (WHERE c.id = ANY(v_option_ids))
                 > greatest(1, least(g.max_select, count(*)))
      ) THEN
        RAISE EXCEPTION 'OPTION_SELECTION_INVALID' USING ERRCODE = 'P0001';
      END IF;

      SELECT coalesce(
        jsonb_agg(
          jsonb_build_object('id', c.id, 'name', c.name, 'price', round(c.price, v_dec))
          ORDER BY u.ord
        ),
        '[]'::jsonb
      )
        INTO v_options_json
        FROM unnest(v_option_ids) WITH ORDINALITY AS u(cid, ord)
        JOIN public.option_choices c ON c.id = u.cid;
    END IF;

    v_unit := round(v_prod_price + v_option_total, v_dec);
    v_total := v_total + round(v_unit * v_qty, v_dec);
    v_lines := v_lines || jsonb_build_object(
      'ord', v_rec.ord,
      'product_id', v_prod_id,
      'product_name', v_prod_name,
      'quantity', v_qty,
      'unit_price', v_unit,
      'addons', v_options_json,
      'notes', nullif(left(coalesce(v_rec.item ->> 'notes', ''), 200), '')
    );
  END LOOP;
  v_total := round(v_total, v_dec);

  BEGIN
    INSERT INTO public.orders (
      project_id, table_id, type, status, total_amount, notes, order_number,
      client_request_id
    ) VALUES (
      p_project_id, p_table_id, p_type::public.order_type,
      p_status::public.order_status, v_total, left(p_notes, 500), 0,
      p_client_request_id
    )
    RETURNING id, order_number INTO v_order_id, v_order_number;
  EXCEPTION WHEN unique_violation THEN
    IF p_client_request_id IS NULL THEN
      RAISE;
    END IF;
    SELECT * INTO v_existing
      FROM public.orders
     WHERE project_id = p_project_id
       AND client_request_id = p_client_request_id;
    IF NOT FOUND THEN
      RAISE;
    END IF;
    RETURN jsonb_build_object(
      'id', v_existing.id,
      'status', v_existing.status,
      'total_amount', v_existing.total_amount,
      'order_number', v_existing.order_number,
      'replayed', true
    );
  END;

  -- Decrement legacy portion stock once per product, aggregating duplicate cart
  -- lines. Any failure rolls the newly inserted order back with the transaction.
  FOR v_rec IN
    SELECT (x.value ->> 'product_id')::uuid AS product_id,
           sum((x.value ->> 'quantity')::integer)::integer AS quantity
      FROM jsonb_array_elements(v_lines) AS x(value)
     GROUP BY (x.value ->> 'product_id')::uuid
     ORDER BY (x.value ->> 'product_id')::uuid
  LOOP
    SELECT p.stock, p.name, p.daily_stock, p.stock_day
      INTO v_prod_stock, v_prod_name, v_prod_daily, v_prod_stock_day
      FROM public.products p
     WHERE p.id = v_rec.product_id
     FOR UPDATE;
    -- Daily portions (2026-12-16): the number staff enter is «what is left
    -- TODAY». Yesterday's leftover is not stock, and a daily product nobody has
    -- counted yet today is sold out.
    IF v_prod_daily AND (
         v_prod_stock IS NULL
         OR v_prod_stock_day IS DISTINCT FROM public.business_date(p_project_id)
       ) THEN
      v_prod_stock := 0;
    END IF;
    IF v_prod_stock IS NOT NULL THEN
      IF v_prod_stock < v_rec.quantity THEN
        RAISE EXCEPTION 'OUT_OF_STOCK: % (باقي %)', v_prod_name, v_prod_stock
          USING ERRCODE = 'P0001';
      END IF;
      UPDATE public.products
         SET stock = stock - v_rec.quantity
       WHERE id = v_rec.product_id;
    END IF;
  END LOOP;

  -- Aggregate every recipe requirement for the full cart and lock ingredients
  -- by UUID. Thus carts with overlapping recipes cannot deadlock or oversell.
  FOR v_rec IN
    SELECT i.id AS ingredient_id,
           i.name,
           i.unit,
           sum(pi.quantity_per_product * (x.value ->> 'quantity')::numeric) AS needed
      FROM jsonb_array_elements(v_lines) AS x(value)
      JOIN public.product_ingredients pi
        ON pi.product_id = (x.value ->> 'product_id')::uuid
       AND pi.project_id = p_project_id
      JOIN public.ingredients i
        ON i.id = pi.ingredient_id
       AND i.project_id = p_project_id
     GROUP BY i.id, i.name, i.unit
     ORDER BY i.id
  LOOP
    SELECT i.quantity_on_hand INTO v_stock
      FROM public.ingredients i
     WHERE i.id = v_rec.ingredient_id
       AND i.project_id = p_project_id
     FOR UPDATE;
    IF v_stock < v_rec.needed THEN
      RAISE EXCEPTION 'OUT_OF_INGREDIENT_STOCK: % (باقي % %)',
        v_rec.name, v_stock, v_rec.unit USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.ingredients
       SET quantity_on_hand = quantity_on_hand - v_rec.needed
     WHERE id = v_rec.ingredient_id
     RETURNING quantity_on_hand INTO v_after;

    INSERT INTO public.inventory_movements (
      project_id, ingredient_id, order_id, movement_type,
      quantity_delta, stock_after, unit, actor_user_id
    ) VALUES (
      p_project_id, v_rec.ingredient_id, v_order_id, 'consume',
      -v_rec.needed, v_after, v_rec.unit, v_caller
    );
  END LOOP;

  FOR v_line IN
    SELECT value FROM jsonb_array_elements(v_lines)
     ORDER BY (value ->> 'ord')::integer
  LOOP
    INSERT INTO public.order_items (
      order_id, product_id, product_name, quantity, unit_price, addons, notes,
      portion_stock_deducted
    ) VALUES (
      v_order_id,
      (v_line ->> 'product_id')::uuid,
      v_line ->> 'product_name',
      (v_line ->> 'quantity')::integer,
      (v_line ->> 'unit_price')::numeric,
      coalesce(v_line -> 'addons', '[]'::jsonb),
      v_line ->> 'notes',
      EXISTS (
        SELECT 1 FROM public.products p
         WHERE p.id = (v_line ->> 'product_id')::uuid AND p.stock IS NOT NULL
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'id', v_order_id,
    'status', p_status,
    'total_amount', v_total,
    'order_number', v_order_number,
    'replayed', false
  );
END;
$function$;

-- ---------------------------------------------------------------------------
-- modify_order_items: the same daily-stock rule when an order is edited.
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- transfer_table_session: customer moved to another table.
--   * target free   → the same session moves (bill and order number kept).
--   * target busy   → orders merge into the target's open session and the
--                     source session is closed with a reason.
-- ---------------------------------------------------------------------------
create or replace function public.transfer_table_session(p_session_id uuid, p_to_table_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_sess public.table_sessions%rowtype;
  v_target public.table_sessions%rowtype;
  v_moved integer := 0;
begin
  select * into v_sess from public.table_sessions where id = p_session_id for update;
  if not found then
    raise exception 'SESSION_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if not public.is_project_member(v_sess.project_id) then
    raise exception 'NOT_AUTHORIZED' using errcode = 'insufficient_privilege';
  end if;
  if v_sess.closed_at is not null then
    raise exception 'SESSION_CLOSED' using errcode = 'check_violation';
  end if;
  if p_to_table_id = v_sess.table_id then
    raise exception 'SAME_TABLE' using errcode = 'check_violation';
  end if;

  perform 1 from public.tables t
   where t.id = p_to_table_id and t.project_id = v_sess.project_id
   for update;
  if not found then
    raise exception 'TABLE_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  select * into v_target
    from public.table_sessions s
   where s.table_id = p_to_table_id and s.closed_at is null
   for update;

  if found then
    update public.orders
       set session_id = v_target.id, table_id = p_to_table_id
     where session_id = v_sess.id;
    get diagnostics v_moved = row_count;
    if v_sess.bill_requested_at is not null and v_target.bill_requested_at is null then
      update public.table_sessions
         set bill_requested_at = v_sess.bill_requested_at
       where id = v_target.id;
    end if;
    update public.table_sessions
       set closed_at = now(),
           closed_by = auth.uid(),
           closed_automatically = false,
           close_reason = 'نُقلت إلى طاولة أخرى'
     where id = v_sess.id;
    return jsonb_build_object(
      'moved_orders', v_moved,
      'merged', true,
      'session_id', v_target.id,
      'table_id', p_to_table_id
    );
  end if;

  update public.table_sessions set table_id = p_to_table_id where id = v_sess.id;
  update public.orders set table_id = p_to_table_id where session_id = v_sess.id;
  get diagnostics v_moved = row_count;
  return jsonb_build_object(
    'moved_orders', v_moved,
    'merged', false,
    'session_id', v_sess.id,
    'table_id', p_to_table_id
  );
end;
$function$;

revoke all on function public.transfer_table_session(uuid, uuid) from public;
grant execute on function public.transfer_table_session(uuid, uuid) to authenticated;
