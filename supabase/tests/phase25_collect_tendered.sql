-- phase25 — PROD-03 (2026-12-31): «المبلغ المستلم» at the table
--
-- collect_table_session gained ONE optional numeric argument (p_tendered). NULL keeps
-- the old behaviour; a value below the collected total must abort (SHORT_TENDER) and
-- the change must land on the ledger row that closed the session.
--
-- Data-free assertions (the function reads orders/table_sessions, so a full cash-out
-- fixture lives in the e2e smoke). These pin the contract and the EXECUTE surface.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(4);

-- ---------------------------------------------------------------- 1. one signature only
SELECT is(
  (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'collect_table_session'),
  1,
  'collect_table_session has exactly one signature (the 2-arg one is gone)'
);

-- ---------------------------------------------------------------- 2. the new argument exists
SELECT ok(
  (SELECT pg_get_function_identity_arguments(p.oid)
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'collect_table_session')
  LIKE '%p_tendered numeric%',
  'collect_table_session accepts p_tendered'
);

-- ---------------------------------------------------------------- 3. a short tender aborts
SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'collect_table_session')
  LIKE '%SHORT_TENDER%',
  'a tendered amount below the total raises SHORT_TENDER'
);

-- ---------------------------------------------------------------- 4. the change is ledgered
SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'collect_table_session')
  LIKE '%set tendered = v_tendered, change = v_change%',
  'the change is written on the last order_payments row (tendered/change columns)'
);

SELECT * FROM finish();
ROLLBACK;
