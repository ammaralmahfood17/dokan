-- phase22_refund_bucket.sql — a voided paid sale is reported, and the shelf is restored net
--
-- Two accounting defects found by the second audit pass:
--   1. cancelling an ALREADY-PAID order removed it from every money bucket (a
--      cancelled order is excluded from cash/benefitpay/unspecified/net) while no
--      record said the money went back. Refunds are now their own bucket.
--   2. cancelling after an EDIT restored only the original 'consume' movements and
--      ignored the 'adjustment' rows, so the shelf drifted on every
--      edit-then-cancel.
--
-- Proven on production inside a ROLLBACK: voiding a paid 2.500 sale reported
-- refunded_total 2.500 / refunded_count 1 with paid_at still set; consume -0.400
-- plus adjustment +0.200 restored exactly +0.200 (1000.000 -> 1000.200).

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(5);

SELECT has_column('public', 'day_closures', 'refunded_total',
  'a closure reports the money refunded after payment');

SELECT has_column('public', 'day_closures', 'refunded_count',
  'a closure counts the refunded orders');

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'close_business_day'
       AND prosrc LIKE '%refunded_total%'
       AND prosrc LIKE '%coalesce(paid_at, created_at)%'
  ),
  'the day follows the money: bucketed by paid_at, falling back to created_at'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'advance_order_status'
       AND prosrc LIKE '%movement_type IN (''consume'', ''adjustment'')%'
       AND prosrc LIKE '%HAVING sum(-quantity_delta) > 0%'
  ),
  'cancelling restores the NET consumption, not the original single consume row'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.close_business_day(uuid,uuid,date)', 'EXECUTE'),
  'anon still cannot close a business day'
);

SELECT * FROM finish();
ROLLBACK;
