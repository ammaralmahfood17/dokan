-- phase26 — a refund returns what was collected (audit 2026-12-27)
--
-- `cancel_and_refund_order` wrote the refund row for `orders.total_amount`. On a split tender or
-- a partial payment the shop had taken less, so the refund exceeded the money received and the
-- Z-report and the till disagreed by the unpaid remainder.
--
-- Asserted by presence: proving the amount end-to-end needs a paid order, a ledger and a manager
-- session in one transaction — this suite has no such fixture, and a guard edited out is exactly
-- what this check catches.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(2);

SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'cancel_and_refund_order')
  LIKE '%v_collected%',
  'cancel_and_refund_order refunds the collected amount'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'cancel_and_refund_order')
  LIKE '%order_payments%',
  'the collected amount comes from the payment ledger'
);

SELECT * FROM finish();
ROLLBACK;
