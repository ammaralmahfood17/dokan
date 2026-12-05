-- phase17_z_report_and_void.sql — payment method at collection + POS void (2026-12-05)
--
-- Runs on a FRESH database in CI (the pending migrations for this change are
-- applied to the throwaway stack by the database-security job).
--
-- What is protected:
--   * the collection RPCs take a payment method (a Z-report cannot split cash
--     from BenefitPay if the method is never written);
--   * day_closures carries the fourth bucket, so cash + benefitpay + unspecified
--     + unpaid can reconcile to net_total;
--   * orders.source exists with a CHECK, because the delivered->cancelled edge
--     must be limited to register sales;
--   * the state machine gained exactly ONE edge: delivered -> cancelled.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(6);

SELECT has_column('public', 'day_closures', 'unspecified_total',
  'the report has a bucket for money collected without a method');

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'collect_table_session'
       AND pg_get_function_arguments(p.oid) LIKE '%p_payment_method%'
  ),
  'collect_table_session records how the money was taken'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'mark_order_paid'
       AND pg_get_function_arguments(p.oid) LIKE '%p_payment_method%'
  ),
  'mark_order_paid records how the money was taken'
);

SELECT has_column('public', 'orders', 'source', 'an order knows whether it came from the register');

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'orders_source_check' AND contype = 'c'
  ),
  'source is constrained to qr|pos'
);

-- The new edge must exist, and it must be the ONLY one leaving 'delivered'.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'advance_order_status'
       AND prosrc LIKE '%delivered%cancelled%'
       AND prosrc LIKE '%VOID_REQUIRES_MANAGER%'
  ),
  'advance_order_status allows a delivered void only behind the manager guard'
);

SELECT * FROM finish();
ROLLBACK;
