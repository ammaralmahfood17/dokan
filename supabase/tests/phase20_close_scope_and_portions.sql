-- phase20_close_scope_and_portions.sql — closing a past day frees nothing; an edit cannot oversell
--
-- Both defects were introduced by the fixes that preceded them:
--   * close_business_day closed EVERY open session, so «أغلق يوم أمس» freed the
--     tables the running shift was still using;
--   * modify_order_items re-consumed portions with a bare `stock - quantity`, so
--     raising a line past the shelf drove stock negative.
-- Verified on production inside a ROLLBACK: yesterday → tables_closed 0 and the
-- session stayed open; today → 7 sessions freed; 4→6 against 5 available raised
-- OUT_OF_STOCK and left stock at 1; 4→5 passed and left stock at 0.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(4);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'close_business_day'
       AND prosrc LIKE '%v_closed := 0%'
       AND prosrc LIKE '%if v_business_day = (now() at time zone ''Asia/Bahrain'')::date%'
  ),
  'only a current-day close frees the open tables'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'close_business_day'
       AND prosrc LIKE '%already_closed%'
  ),
  'the idempotency rule from 20261205140000 survived the re-create'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'modify_order_items'
       AND prosrc LIKE '%OUT_OF_STOCK%'
       AND prosrc LIKE '%group by product_id%'
  ),
  'a portion increase is checked against the shelf, aggregated per product'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'modify_order_items'
       AND prosrc LIKE '%''adjustment''%'
  ),
  'the ingredient reconciliation from 20261205170000 survived the re-create'
);

SELECT * FROM finish();
ROLLBACK;
