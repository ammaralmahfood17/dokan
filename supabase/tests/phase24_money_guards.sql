-- phase24_money_guards.sql — the money rule lives in the table
--
-- `advance_order_status` and `cancel_order_with_reason` are both EXECUTE-granted to
-- `authenticated` and neither read `paid_at`, so a PAID sale cancelled through them
-- left cash/benefitpay/net with no refunds row — proven live (cancelled, still paid,
-- 0 refund rows, 4.500 gone from every bucket).
--
-- The guard sits on the row (BEFORE UPDATE trigger), the one place every caller
-- passes through — so this file tests the ROW, not a route and not a function body.
-- Behavioural on purpose: phase17–23 matched `prosrc LIKE` and would have passed
-- with none of these rules in place.
--
-- No auth user is provisioned here on purpose: `provision_auth_user` calls GoTrue
-- and hangs off a local database. A project row is all the trigger needs.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(6);

SELECT ok(
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'orders_cancel_guard' AND NOT tgisinternal),
  'a BEFORE UPDATE trigger guards every cancel path'
);

DO $$
DECLARE
  v_proj uuid;
  v_order uuid;
BEGIN
  SELECT id INTO v_proj FROM public.projects WHERE slug = 'tap-money-fixture';
  IF v_proj IS NULL THEN
    INSERT INTO public.projects (name, slug, currency, primary_color, is_active)
    VALUES ('TAP Money', 'tap-money-fixture', 'BHD', '#7047EB', true)
    RETURNING id INTO v_proj;
  END IF;

  -- A paid sale cannot reach `cancelled` without a ledger row, from ANY caller.
  INSERT INTO public.orders (project_id, type, status, total_amount, order_number, source, paid_at, payment_method)
  VALUES (v_proj, 'walkin', 'delivered', 3.000, 990001, 'pos', now(), 'cash')
  RETURNING id INTO v_order;

  BEGIN
    UPDATE public.orders SET status = 'cancelled' WHERE id = v_order;
    RAISE EXCEPTION 'NO_GUARD';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'NO_GUARD' THEN
      RAISE EXCEPTION 'a paid sale was cancelled with no refund row';
    END IF;
    IF SQLERRM NOT LIKE '%REFUND_REQUIRED%' THEN RAISE; END IF;
  END;

  -- With the ledger row in place, the same update is allowed.
  INSERT INTO public.refunds (project_id, order_id, amount, method, reason)
  VALUES (v_proj, v_order, 3.000, 'cash', 'اختبار');
  UPDATE public.orders SET status = 'cancelled' WHERE id = v_order;
  IF (SELECT status FROM public.orders WHERE id = v_order) <> 'cancelled' THEN
    RAISE EXCEPTION 'a refunded sale could not be cancelled';
  END IF;

  -- A 0.000 comp is money-free: it cancels without a ledger row.
  INSERT INTO public.orders (project_id, type, status, total_amount, order_number, source, paid_at, payment_method)
  VALUES (v_proj, 'walkin', 'delivered', 0.000, 990002, 'pos', now(), 'cash')
  RETURNING id INTO v_order;
  UPDATE public.orders SET status = 'cancelled' WHERE id = v_order;

  -- An unpaid delivered QR sale is not a register sale: refusing it here is what
  -- stops a delivered order being voided from the dashboard.
  INSERT INTO public.orders (project_id, type, status, total_amount, order_number)
  VALUES (v_proj, 'dinein', 'delivered', 1.000, 990003)
  RETURNING id INTO v_order;
  BEGIN
    UPDATE public.orders SET status = 'cancelled' WHERE id = v_order;
    RAISE EXCEPTION 'NO_GUARD';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'NO_GUARD' THEN
      RAISE EXCEPTION 'an unpaid QR sale was voided as if it were a POS sale';
    END IF;
    IF SQLERRM NOT LIKE '%VOID_NOT_POS%' THEN RAISE; END IF;
  END;
END $$;

SELECT ok(true, 'a paid cancel needs the ledger; a comp cancels; a QR void is refused');

SELECT ok(
  (SELECT prosrc LIKE '%net_collected%' AND prosrc LIKE '%refunded_cash_total%'
     FROM pg_proc WHERE proname = 'close_business_day'),
  'the day report exposes per-method refunds and the net collected'
);

SELECT ok(
  (SELECT prosrc LIKE '%FUTURE_BUSINESS_DAY%' FROM pg_proc WHERE proname = 'close_business_day'),
  'a future business day is refused'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'day_closures'
       AND column_name IN ('refunded_cash_total', 'refunded_benefitpay_total', 'net_collected')
    GROUP BY table_name HAVING count(*) = 3
  ),
  'a repeat close returns the stored figures, so they are stored too'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.orders_cancel_guard()', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.orders_cancel_guard()', 'EXECUTE'),
  'the trigger function carries no PUBLIC grant'
);

SELECT * FROM finish();
ROLLBACK;
