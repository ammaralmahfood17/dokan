-- ============================================================================
-- A required option group cannot be skipped by omitting the addons array
-- 2026-12-27 (audit 2026-12-27, item 5)
-- ============================================================================
-- The min/max selection check sat INSIDE the branch that runs only when the cart sent at
-- least one recognised addon. A client that simply omitted `addons` (or sent ids that did not
-- resolve) skipped the check altogether: a product with a required group — a mandatory size,
-- a non-optional side — was written at its base price with nothing selected, and the kitchen
-- got an order it could not make as priced.
--
-- The check now runs for every line, with an empty selection included. Restated from the live
-- definition (pg_get_functiondef) so this replaces exactly what is running today.
-- ============================================================================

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

    -- Audit 2026-12-27 §5: this check lived inside the `addons present` branch, so a cart
    -- that simply omitted the addons array skipped it entirely — a product whose group has
    -- min_select >= 1 (a required size, a mandatory side) could be ordered with nothing
    -- selected, at the base price. Run it for every line, empty selection included.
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

revoke all on function public.create_order_transactional(uuid, text, text, numeric, integer, jsonb, uuid, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.create_order_transactional(uuid, text, text, numeric, integer, jsonb, uuid, text, uuid, uuid) to service_role;
