-- phase18_close_and_edit_guards.sql — idempotent close, stock CAS, edit guards
--
-- Runs on a FRESH database in CI, after the pending migrations for this change
-- are applied by the database-security job.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(8);

-- 1. day_closures knows which business day it closes, and only one row per day.
SELECT has_column('public', 'day_closures', 'business_day',
  'a closure records the business day it covers');

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_indexes
     WHERE schemaname = 'public' AND indexname = 'day_closures_one_per_day'
       AND indexdef LIKE '%UNIQUE%'
  ),
  'one closure per project per business day, enforced by the database'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'day_closures_project_id_fkey' AND confdeltype = 'c'
  ),
  'a closure cascades with its project (tenant teardown is possible)'
);

-- 2. close_business_day takes the day explicitly and answers idempotently.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'close_business_day'
       AND pg_get_function_arguments(p.oid) LIKE '%p_business_day%'
       AND pg_get_function_arguments(p.oid) NOT LIKE '%p_business_day%p_%'
       AND prosrc LIKE '%already_closed%'
  ),
  'close_business_day accepts the day and reports an existing closure'
);

-- 3. Product save is a compare-and-set.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'upsert_product_with_options'
       AND pg_get_function_arguments(p.oid) LIKE '%p_stock_expected%'
       AND prosrc LIKE '%STOCK_CHANGED%'
  ),
  'a product save cannot overwrite stock it did not see'
);

-- 4. Order edits refuse to empty an order or un-collect money.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'modify_order_items'
       AND prosrc LIKE '%ORDER_EMPTY%'
       AND prosrc LIKE '%PAID_ORDER_NOT_EDITABLE%'
  ),
  'an edit cannot delete every line, nor reduce a paid order'
);

-- 5. The recreated functions kept their grants (no PUBLIC/anon EXECUTE).
SELECT ok(
  NOT has_function_privilege('anon',
    'public.upsert_product_with_options(uuid,uuid,text,text,text,numeric,uuid,boolean,text,integer,jsonb,integer,boolean)',
    'EXECUTE'),
  'anon cannot save products'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.close_business_day(uuid,uuid,date)', 'EXECUTE'),
  'anon cannot close a business day'
);

SELECT * FROM finish();
ROLLBACK;
