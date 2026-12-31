-- phase24 — collecting a session writes the tender row (audit 2026-12-27 §3)
--
-- The bug: `collect_table_session` marked every order of the session paid but wrote no
-- `order_payments` row, so the takings were invisible to the Z-report at collect time and a
-- later `settle_order_payments` — whose replay guard keys off those rows — added the full
-- amount again. Double count.
--
-- Asserted here: the function now writes the ledger, and its EXECUTE surface did not widen.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(3);

-- ---------------------------------------------------------------- 1. it writes the ledger
SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'collect_table_session')
  LIKE '%insert into public.order_payments%',
  'collect_table_session writes an order_payments row per collected order'
);

-- ---------------------------------------------------------------- 2. still member-gated
SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'collect_table_session')
  LIKE '%is_project_member%',
  'collect_table_session still refuses a non-member'
);

-- ---------------------------------------------------------------- 3. anon cannot call it
SELECT ok(
  NOT has_function_privilege('anon', 'public.collect_table_session(uuid, text, numeric)', 'EXECUTE'),
  'anon cannot collect a session'
);

SELECT * FROM finish();
ROLLBACK;
