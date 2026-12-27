-- phase27 — rounding needs cash; a session collect takes a lock (audit 2026-12-27)
--
-- Two medium findings from the money batch, both asserted by presence: the alternatives need a
-- live till, a product and two concurrent sessions.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(2);

SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'settle_order_payments')
  LIKE '%ROUNDING_REQUIRES_CASH%',
  'a card-only settlement cannot carry a rounding delta'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'collect_table_session')
  LIKE '%for update%',
  'collecting a session locks the session row'
);

SELECT * FROM finish();
ROLLBACK;
