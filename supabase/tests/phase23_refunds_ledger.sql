-- phase23_refunds_ledger.sql — refunds are recorded, guarded, and reported by date
--
-- Before this, the report INFERRED a refund from (status = cancelled AND paid_at
-- IS NOT NULL): no row said how the money went back or when. A cash refund handed
-- over today for yesterday's sale landed on yesterday's date, and the day the
-- money actually left the drawer showed nothing.
--
-- Proven on production inside a ROLLBACK: cancel_and_refund_order on a paid 3.000
-- sale answered {refunded:true, amount:3.000}, a second call raised
-- ALREADY_REFUNDED, and close_business_day read refunded_total 3.000 /
-- refunded_count 1 from the ledger.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(7);

SELECT has_table('public', 'refunds', 'refunds have a ledger');

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_indexes
     WHERE schemaname = 'public' AND indexname = 'refunds_one_per_order'
       AND indexdef LIKE '%UNIQUE%'
  ),
  'money goes back at most once per order'
);

SELECT col_not_null('public', 'refunds', 'amount', 'a refund always has an amount');
SELECT col_not_null('public', 'refunds', 'method', 'a refund always names its method');

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.refunds'::regclass),
  'RLS is on for the refunds ledger'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.cancel_and_refund_order(uuid,text,text,text,uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.cancel_and_refund_order(uuid,text,text,text,uuid)', 'EXECUTE'),
  'only a signed-in caller may refund, and the RPC itself checks owner/manager'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'close_business_day'
       AND prosrc LIKE '%from public.refunds%'
  ),
  'the day report reads the refund ledger, dated by when the money moved'
);

SELECT * FROM finish();
ROLLBACK;
