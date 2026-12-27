-- phase22 — the payment ledger cannot be written by a session (audit 2026-12-27 §1)
--
-- The finding: `order_payments` was INSERT-able by any authenticated member through
-- PostgREST, so a cashier could file a 0.001 payment for a 12.000 order, back-date it into
-- last week's Z-report, and sign it with the owner's id. The app itself never inserts here —
-- every paid path goes through mark_order_paid / settle_order_payments — so the privilege was
-- pure attack surface.
--
-- What this asserts: the privilege is gone, the policy that granted it is gone, and the
-- trigger that keeps the clock/actor/tenant honest is installed. Read-only in effect: the
-- whole file runs inside a transaction that ends with ROLLBACK.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(3);

-- ---------------------------------------------------------------- 1. no INSERT for a session
SELECT ok(
  NOT has_table_privilege('authenticated', 'public.order_payments', 'INSERT'),
  'authenticated cannot INSERT into order_payments'
);

-- ---------------------------------------------------------------- 2. the granting policy is gone
SELECT ok(
  NOT EXISTS (
    SELECT 1
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename  = 'order_payments'
       AND cmd        = 'INSERT'
  ),
  'no INSERT policy remains on order_payments'
);

-- ---------------------------------------------------------------- 3. the integrity trigger exists
SELECT ok(
  EXISTS (
    SELECT 1
      FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relname = 'order_payments'
       AND t.tgname  = 'order_payments_integrity'
       AND NOT t.tgisinternal
  ),
  'order_payments_integrity trigger is installed'
);

SELECT * FROM finish();
ROLLBACK;
