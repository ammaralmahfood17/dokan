-- phase32_z_report_from_ledger.sql — the Z-report counts tenders, not one scalar
--
-- Phase 0's last piece: `close_business_day` bucketed a day by `orders.payment_method`,
-- so a split sale landed entirely in one drawer and a rounded sale put the PRICED
-- total in the drawer while the PAID amount came in. These assertions pin the two
-- things that make the report honest again, plus the guards the rewrite must keep.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(5);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'close_business_day') LIKE '%order_payments%',
  'the day buckets come from the tender ledger'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'close_business_day') LIKE '%rounding_total%',
  'the rounding correction gets its own line on the report'
);

SELECT ok(
  (SELECT prosecdef AND proconfig IS NOT NULL FROM pg_proc
    WHERE proname = 'close_business_day'
      AND pg_get_function_identity_arguments(oid) = 'p_project_id uuid, p_caller_user_id uuid, p_business_day date'),
  'still SECURITY DEFINER with a pinned search_path'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'close_business_day') LIKE '%FUTURE_BUSINESS_DAY%'
  AND (SELECT prosrc FROM pg_proc WHERE proname = 'close_business_day') LIKE '%refunds%'
  AND (SELECT prosrc FROM pg_proc WHERE proname = 'close_business_day') LIKE '%already_closed%',
  'the future-day refusal, the refund ledger and the idempotent re-close all survive'
);

SELECT ok(
  has_function_privilege('authenticated', 'public.close_business_day(uuid, uuid, date)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.close_business_day(uuid, uuid, date)', 'EXECUTE'),
  'staff can close a day, anon cannot'
);

SELECT * FROM finish();
ROLLBACK;
