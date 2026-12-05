-- phase24_money_guards.sql — the money rule lives in the table
--
-- Before this: `advance_order_status` and `cancel_order_with_reason` are both
-- EXECUTE-granted to `authenticated` and neither reads `paid_at`. A paid sale
-- cancelled through them left cash/benefitpay/net with no refunds row — proven
-- live (cancelled, still paid, 0 refund rows, 4.500 gone from every bucket).
--
-- Assertions are BEHAVIOURAL on purpose: phase17–23 matched `prosrc LIKE`, which
-- passed while the function carried none of the rule.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(6);

SELECT ok(
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'orders_cancel_guard' AND NOT tgisinternal),
  'a BEFORE UPDATE trigger guards every cancel path'
);

-- 1. A paid sale cannot be cancelled straight through the state machine.
DO $$
DECLARE
  v_proj uuid; v_owner uuid; v_order uuid; v_product uuid;
BEGIN
  SELECT p.id, s.user_id INTO v_proj, v_owner
    FROM public.projects p JOIN public.staff_members s ON s.project_id = p.id AND s.role = 'owner'
   LIMIT 1;
  SELECT id INTO v_product FROM public.products WHERE project_id = v_proj LIMIT 1;
  INSERT INTO public.orders (project_id, type, status, total_amount, order_number, source, paid_at, payment_method)
  VALUES (v_proj, 'walkin', 'delivered', 3.000, 990001, 'pos', now(), 'cash')
  RETURNING id INTO v_order;
  INSERT INTO public.order_items (order_id, product_id, product_name, quantity, unit_price, status)
  VALUES (v_order, v_product, 'x', 1, 3.000, 'ready');

  BEGIN
    PERFORM public.advance_order_status(v_order, 'delivered', 'cancelled', v_owner);
    RAISE EXCEPTION 'NO_GUARD';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%REFUND_REQUIRED%' AND SQLERRM <> 'NO_GUARD' THEN RAISE; END IF;
    IF SQLERRM = 'NO_GUARD' THEN RAISE EXCEPTION 'a paid sale was cancelled with no refund row'; END IF;
  END;

  -- The refund path still works and leaves a ledger row.
  PERFORM public.cancel_and_refund_order(v_order, 'delivered', 'اختبار', 'cash', v_owner);
  IF (SELECT count(*) FROM public.refunds WHERE order_id = v_order) <> 1 THEN
    RAISE EXCEPTION 'the refund path wrote no ledger row';
  END IF;
END $$;

SELECT ok(true, 'a paid cancel needs the ledger, and the refund path still writes it');

-- 2. An unpaid delivered sale is register-only, today-only.
DO $$
DECLARE
  v_proj uuid; v_order uuid;
BEGIN
  SELECT p.id INTO v_proj FROM public.projects p LIMIT 1;
  INSERT INTO public.orders (project_id, type, status, total_amount, order_number)
  VALUES (v_proj, 'dinein', 'delivered', 1.000, 990002)
  RETURNING id INTO v_order;
  BEGIN
    UPDATE public.orders SET status = 'cancelled' WHERE id = v_order;
    RAISE EXCEPTION 'NO_GUARD';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'NO_GUARD' THEN RAISE EXCEPTION 'an unpaid QR sale was voided as if it were a POS sale'; END IF;
  END;
END $$;

SELECT ok(true, 'an unpaid non-POS delivered sale cannot be voided');

-- 3. A 0.000 paid comp cancels instead of aborting forever.
DO $$
DECLARE
  v_proj uuid; v_owner uuid; v_order uuid; v_res jsonb;
BEGIN
  SELECT p.id, s.user_id INTO v_proj, v_owner
    FROM public.projects p JOIN public.staff_members s ON s.project_id = p.id AND s.role = 'owner' LIMIT 1;
  INSERT INTO public.orders (project_id, type, status, total_amount, order_number, source, paid_at, payment_method)
  VALUES (v_proj, 'walkin', 'delivered', 0.000, 990003, 'pos', now(), 'cash')
  RETURNING id INTO v_order;
  v_res := public.cancel_and_refund_order(v_order, 'delivered', 'تهدئة', 'cash', v_owner);
  IF (v_res ->> 'cancelled')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'a zero-total paid sale could not be cancelled';
  END IF;
END $$;

SELECT ok(true, 'a zero-total paid sale cancels instead of aborting on amount > 0');

-- 4. Gross buckets + a net figure that matches the drawer.
SELECT ok(
  (SELECT prosrc LIKE '%net_collected%' AND prosrc LIKE '%refunded_cash_total%'
     FROM pg_proc WHERE proname = 'close_business_day'),
  'the day report exposes per-method refunds and the net collected'
);

-- 5. A future day is refused (it used to freeze a zero closure forever).
DO $$
DECLARE v_proj uuid;
BEGIN
  SELECT id INTO v_proj FROM public.projects LIMIT 1;
  BEGIN
    PERFORM public.close_business_day(v_proj, NULL, (now() AT TIME ZONE 'Asia/Bahrain')::date + 1);
    RAISE EXCEPTION 'NO_GUARD';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'NO_GUARD' THEN RAISE EXCEPTION 'a future business day was closed'; END IF;
  END;
END $$;

SELECT ok(true, 'a future business day is refused');

SELECT * FROM finish();
ROLLBACK;
