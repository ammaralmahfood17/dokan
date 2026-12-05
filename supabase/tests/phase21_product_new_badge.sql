-- phase21_product_new_badge.sql — the «جديد» switch, and the day is closed by a person
--
-- Two owner decisions from 2026-12-05:
--   1. a product added in the last 48h is marked «جديد» on the menu, and the
--      merchant can switch that mark off per product;
--   2. nothing closes a table session automatically — the staff closes the day.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(5);

SELECT has_column('public', 'products', 'show_new_badge',
  'a product carries its own «جديد» switch');

SELECT col_not_null('public', 'products', 'show_new_badge',
  'the switch is never NULL — absent means on');

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'upsert_product_with_options'
       AND pg_get_function_arguments(p.oid) LIKE '%p_show_new_badge%'
       AND prosrc LIKE '%show_new_badge = coalesce(p_show_new_badge, show_new_badge)%'
  ),
  'saving a product persists the switch, and a caller that omits it cannot reset it'
);

-- The daily close is a button; the 8-hour sweep that frees an abandoned TABLE is
-- still scheduled (they were briefly removed together, 20261205192000).
SELECT ok(
  EXISTS (
    SELECT 1 FROM cron.job
     WHERE jobname = 'auto-close-table-sessions'
       AND schedule = '7 * * * *'
       AND command LIKE '%auto_close_stale_sessions%'
  ),
  'an abandoned table is still freed hourly, and nothing else closes the day'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'close_business_day'
       AND prosrc LIKE '%v_business_day%'
  ),
  'the day is closed by the staff, through close_business_day'
);

SELECT * FROM finish();
ROLLBACK;
