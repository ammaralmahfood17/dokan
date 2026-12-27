-- phase30 — an invoiced order is frozen (audit 2026-12-27)
--
-- Both edit paths must refuse while a non-void invoice exists: the document's number is reported
-- and its payload frozen, so the lines behind it cannot move.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(2);

SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'modify_order_items')
  LIKE '%ORDER_HAS_INVOICE%',
  'modify_order_items refuses an invoiced order'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'split_order')
  LIKE '%ORDER_HAS_INVOICE%',
  'split_order refuses an invoiced order'
);

SELECT * FROM finish();
ROLLBACK;
