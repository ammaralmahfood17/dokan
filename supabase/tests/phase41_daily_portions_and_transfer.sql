-- phase41_daily_portions_and_transfer.sql
-- 2026-12-20 — daily portions (products.daily_stock / stock_day) and the table
-- session transfer. Runs on a FRESH database in CI; behaviour is driven inside
-- a rolled-back fixture.
--
-- What is protected:
--   * the two new daily-portions RPCs and transfer_table_session exist and are
--     closed to anon (authenticated only);
--   * the public menu can read the rollover hour (anon column grant);
--   * a daily product whose count is from a previous business day is sold out
--     to create_order_transactional until staff enter today's number;
--   * set_daily_portions stamps today's business date and the order deducts it;
--   * transferring to a free table moves the session (bill kept); transferring
--     into a busy table merges the orders and closes the source session.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(12);

-- ── structure + grants ───────────────────────────────────────────────────────
SELECT has_column('public', 'products', 'daily_stock', 'products.daily_stock exists');
SELECT has_column('public', 'products', 'stock_day', 'products.stock_day exists');

SELECT has_function('public', 'set_daily_portions', ARRAY['uuid', 'jsonb'], 'set_daily_portions exists');
SELECT has_function('public', 'set_product_daily_stock', ARRAY['uuid', 'boolean'], 'set_product_daily_stock exists');
SELECT has_function('public', 'transfer_table_session', ARRAY['uuid', 'uuid'], 'transfer_table_session exists');

SELECT ok(
  NOT has_function_privilege('anon', 'public.set_daily_portions(uuid,jsonb)', 'EXECUTE'),
  'anon cannot set daily portions'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.set_product_daily_stock(uuid,boolean)', 'EXECUTE'),
  'anon cannot toggle a daily product'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.transfer_table_session(uuid,uuid)', 'EXECUTE'),
  'anon cannot transfer a table session'
);
SELECT ok(
  has_function_privilege('authenticated', 'public.set_daily_portions(uuid,jsonb)', 'EXECUTE'),
  'staff (authenticated) can set daily portions'
);
SELECT ok(
  has_function_privilege('authenticated', 'public.transfer_table_session(uuid,uuid)', 'EXECUTE'),
  'staff (authenticated) can transfer a session'
);
SELECT ok(
  has_column_privilege('anon', 'public.projects', 'day_end_hour', 'SELECT'),
  'the public menu can read the rollover hour to normalise daily stock'
);

-- ── behaviour (rolled back at the end) ───────────────────────────────────────
DO $$
DECLARE
  v_user uuid;
  v_project uuid;
  v_t1 uuid; v_t2 uuid; v_t3 uuid;
  v_daily uuid;
  v_day date;
  v_res jsonb;
  v_s1 uuid; v_s2 uuid;
  v_stock integer;
BEGIN
  v_user := public.provision_auth_user('tap-daily@dokan.test', 'Tap-test-123!', 'TAP', true);

  INSERT INTO public.projects (name, slug, currency, primary_color, is_active)
  VALUES ('TAP Daily', 'tap-daily-fixture', 'BHD', '#004d5b', true)
  RETURNING id INTO v_project;

  UPDATE public.projects SET day_end_hour = 0 WHERE id = v_project;

  INSERT INTO public.staff_members (project_id, user_id, role)
  VALUES (v_project, v_user, 'owner');

  INSERT INTO public.tables (project_id, number, slug, is_active, qrcode)
  VALUES (v_project, 1, 'table-1', true, repeat('d', 32)) RETURNING id INTO v_t1;
  INSERT INTO public.tables (project_id, number, slug, is_active, qrcode)
  VALUES (v_project, 2, 'table-2', true, repeat('e', 32)) RETURNING id INTO v_t2;
  INSERT INTO public.tables (project_id, number, slug, is_active, qrcode)
  VALUES (v_project, 3, 'table-3', true, repeat('f', 32)) RETURNING id INTO v_t3;

  INSERT INTO public.products (project_id, name, price, daily_stock, stock)
  VALUES (v_project, 'شعيرية', 1.500, true, NULL)
  RETURNING id INTO v_daily;

  v_day := public.business_date(v_project);

  -- 1. no caller → the role guard refuses.
  BEGIN
    PERFORM public.set_daily_portions(
      v_project,
      jsonb_build_array(jsonb_build_object('product_id', v_daily, 'quantity', 5))
    );
    RAISE EXCEPTION 'FAIL set_daily_portions allowed a caller with no auth.uid()';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  -- act as the owner
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_user::text, true);

  -- 2. yesterday's count is NOT stock: the order path must refuse it.
  UPDATE public.products
     SET stock = 3, stock_day = v_day - 1
   WHERE id = v_daily;

  SET LOCAL ROLE service_role;
  BEGIN
    PERFORM public.create_order_transactional(
      v_project, 'walkin', 'pending', 0, 0,
      jsonb_build_array(jsonb_build_object(
        'product_id', v_daily, 'quantity', 1, 'addons', '[]'::jsonb)),
      NULL, NULL, v_user, NULL
    );
    RAISE EXCEPTION 'FAIL a stale daily count was orderable';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'OUT_OF_STOCK%' THEN RAISE; END IF;
  END;
  RESET ROLE;

  -- 3. one bulk save stamps today's business date.
  v_res := public.set_daily_portions(
    v_project,
    jsonb_build_array(jsonb_build_object('product_id', v_daily, 'quantity', 5))
  );
  IF (v_res ->> 'updated')::int <> 1 OR (v_res ->> 'business_date')::date <> v_day THEN
    RAISE EXCEPTION 'FAIL set_daily_portions returned %', v_res;
  END IF;
  SELECT stock, stock_day INTO v_stock, v_day FROM public.products WHERE id = v_daily;
  IF v_stock <> 5 OR v_day <> public.business_date(v_project) THEN
    RAISE EXCEPTION 'FAIL daily entry did not stamp today (stock=%, day=%)', v_stock, v_day;
  END IF;
  v_day := public.business_date(v_project);

  -- 4. today's count is consumed by a real order (5 → 3).
  SET LOCAL ROLE service_role;
  v_res := public.create_order_transactional(
    v_project, 'walkin', 'pending', 0, 0,
    jsonb_build_array(jsonb_build_object(
      'product_id', v_daily, 'quantity', 2, 'addons', '[]'::jsonb)),
    v_t1, NULL, v_user, NULL
  );
  RESET ROLE;
  SELECT stock INTO v_stock FROM public.products WHERE id = v_daily;
  IF v_stock <> 3 THEN RAISE EXCEPTION 'FAIL daily order left stock % (expected 3)', v_stock; END IF;

  -- the order opened / attached to a session on table 1
  SELECT id INTO v_s1 FROM public.table_sessions
   WHERE table_id = v_t1 AND closed_at IS NULL;
  IF v_s1 IS NULL THEN RAISE EXCEPTION 'FAIL the order did not open a session'; END IF;

  -- 5. transfer to a FREE table → same session, same bill.
  v_res := public.transfer_table_session(v_s1, v_t2);
  IF (v_res ->> 'merged')::boolean OR (v_res ->> 'session_id')::uuid <> v_s1 THEN
    RAISE EXCEPTION 'FAIL transfer to a free table returned %', v_res;
  END IF;
  IF (SELECT table_id FROM public.table_sessions WHERE id = v_s1) <> v_t2 THEN
    RAISE EXCEPTION 'FAIL the session did not move to table 2';
  END IF;
  IF (SELECT table_id FROM public.orders WHERE session_id = v_s1) IS DISTINCT FROM v_t2 THEN
    RAISE EXCEPTION 'FAIL the order did not move with its session';
  END IF;

  -- 6. transfer into a BUSY table → merge, source closed with a reason.
  v_s2 := public.ensure_table_session(v_project, v_t3, now());
  v_res := public.transfer_table_session(v_s1, v_t3);
  IF NOT (v_res ->> 'merged')::boolean OR (v_res ->> 'session_id')::uuid <> v_s2 THEN
    RAISE EXCEPTION 'FAIL transfer into a busy table returned %', v_res;
  END IF;
  IF (SELECT closed_at IS NULL OR close_reason IS NULL
        FROM public.table_sessions WHERE id = v_s1) THEN
    RAISE EXCEPTION 'FAIL the source session was not closed with a reason';
  END IF;
  IF (SELECT session_id FROM public.orders WHERE session_id = v_s2) IS NULL THEN
    RAISE EXCEPTION 'FAIL the order did not merge into the target session';
  END IF;

  -- 7. same table is refused, not a silent no-op.
  BEGIN
    PERFORM public.transfer_table_session(v_s2, v_t3);
    RAISE EXCEPTION 'FAIL transfer to the same table was allowed';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'SAME_TABLE' THEN RAISE; END IF;
  END;

  RAISE NOTICE 'daily portions + transfer fixture passed';
END $$;

SELECT ok(true, 'daily portions and table transfer behave as specified');

SELECT * FROM finish();
ROLLBACK;
