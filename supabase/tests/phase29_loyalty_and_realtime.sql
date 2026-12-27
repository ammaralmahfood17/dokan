-- phase29 — a stamp is per visit, and a resumed socket re-reads (audit 2026-12-27)
--
-- Both findings are behavioural; this file locks the shape that makes them true.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(2);

-- ---------------------------------------------------------------- 1. loyalty dedupe
SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'loyalty_add_stamp')
  LIKE '%duplicate%',
  'loyalty_add_stamp reports a same-visit duplicate instead of writing it'
);

-- ---------------------------------------------------------------- 2. redeem stays guarded
SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'loyalty_redeem')
  LIKE '%for update%',
  'loyalty_redeem still locks the customer row before spending'
);

SELECT * FROM finish();
ROLLBACK;
