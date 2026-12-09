-- phase20_money_core.sql — the money ledger is append-only and tenant-tight
--
-- Phase 0 (spec 90) makes `orders.total_amount` a priced truth that payments are
-- recorded against instead of overwritten. These assertions pin the three things
-- that would silently break it: a ledger row that can be edited, a payment that
-- belongs to another project's order, and a rounding profile whose step cannot be
-- represented at BHD's 3 decimals.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(13);

-- 1. Both objects exist.
SELECT has_table('public', 'order_payments', 'the tender ledger exists');
SELECT has_table('public', 'cash_rounding_profiles', 'the rounding profile table exists');

-- 2. RLS is on for both, and the ledger has no way to be edited.
SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.order_payments'::regclass)
  AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.cash_rounding_profiles'::regclass),
  'RLS is enabled on the ledger and the rounding profile'
);

SELECT is(
  (SELECT count(*)::int FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'order_payments' AND cmd IN ('UPDATE', 'DELETE')),
  0,
  'no UPDATE and no DELETE policy exists on a tender'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.order_payments', 'UPDATE')
  AND NOT has_table_privilege('authenticated', 'public.order_payments', 'DELETE'),
  'authenticated cannot UPDATE or DELETE a tender even outside RLS'
);

-- 3. A payment cannot point at another project's order.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'order_payments_order_project_fk'
       AND contype = 'f'
       AND conrelid = 'public.order_payments'::regclass
  ),
  'order_payments carries the (order_id, project_id) composite FK'
);

-- 4. One active rounding profile per project, and only representable steps.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_indexes
     WHERE schemaname = 'public' AND tablename = 'cash_rounding_profiles'
       AND indexname = 'cash_rounding_profiles_one_active'
       AND indexdef LIKE '%WHERE is_active%'
  ),
  'a second active rounding profile per project is impossible'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'cash_rounding_precision_ck'
       AND pg_get_constraintdef(oid) LIKE '%0.005%'
       AND pg_get_constraintdef(oid) LIKE '%0.100%'
  ),
  'a rounding step must be one of 0.005 / 0.010 / 0.050 / 0.100'
);

-- 5. The delta cannot smuggle revenue: half the largest step is the ceiling.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'orders_rounding_delta_ck'
       AND conrelid = 'public.orders'::regclass
  ),
  'rounding_delta is bounded to half the largest step'
);

-- 6. The invariant the backfill exists for, checked in whatever state the DB is:
--    every paid, positively-priced order has at least one tender row.
SELECT is(
  (SELECT count(*)::int
     FROM public.orders o
    WHERE o.paid_at IS NOT NULL
      AND o.total_amount > 0
      AND NOT EXISTS (SELECT 1 FROM public.order_payments p WHERE p.order_id = o.id)),
  0,
  'no paid order is missing a payment row'
);

-- 7. The one paid path exists, is service-definer, and is not anonymous.
SELECT ok(
  (SELECT prosecdef FROM pg_proc
    WHERE proname = 'mark_order_paid'
      AND pg_get_function_identity_arguments(oid) = 'p_order_id uuid, p_payment_method text'),
  'mark_order_paid is still the single SECURITY DEFINER settlement path'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'mark_order_paid') LIKE '%order_payments%',
  'settling a sale writes the tender ledger, not just the paid flag'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.mark_order_paid(uuid, text)', 'EXECUTE'),
  'anon cannot settle a sale'
);

SELECT * FROM finish();
ROLLBACK;
