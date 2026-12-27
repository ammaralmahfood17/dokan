-- phase28 — settings are a manager's call; portions return to their own day
--   (audit 2026-12-27, medium batch)
--
-- Two findings, both asserted structurally because proving them end-to-end needs two roles and
-- an order from a previous business day inside one transaction.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(3);

-- ---------------------------------------------------------------- 1. rounding is manager-only
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
     WHERE tablename = 'cash_rounding_profiles'
       AND cmd = 'ALL'
       AND qual LIKE '%has_project_role%'
  ),
  'the cash-rounding profile requires owner/manager to change'
);

-- ---------------------------------------------------------------- 2. stations are manager-only
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
     WHERE tablename = 'kitchen_stations'
       AND cmd = 'ALL'
       AND qual LIKE '%has_project_role%'
  ),
  'the kitchen station layout requires owner/manager to change'
);

-- ---------------------------------------------------------------- 3. both restores are day-aware
SELECT ok(
  (SELECT count(*) FROM pg_proc
    WHERE proname IN ('advance_order_status', 'modify_order_items')
      AND (prosrc LIKE '%stock_day IS NULL%' OR prosrc LIKE '%stock_day is null%')) = 2,
  'both stock restores check the portion day before returning stock'
);

SELECT * FROM finish();
ROLLBACK;
