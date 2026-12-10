-- phase40_loyalty_stamps.sql — the card is a ledger, and only two doors write it
--
-- Phase 6. What these assertions protect:
--   1. the balance is a SUM over append-only rows, not a counter somebody can edit,
--   2. the shop's staff can READ its cards and nothing else,
--   3. both write paths are granted RPCs — a client-writable ledger is a
--      client-editable balance,
--   4. the phone is unique per project (one person, one card).

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(8);

SELECT ok(
  to_regclass('public.customers') IS NOT NULL
  AND to_regclass('public.loyalty_events') IS NOT NULL,
  'customers and their stamp ledger exist'
);

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.customers'::regclass)
  AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.loyalty_events'::regclass),
  'RLS is on for both'
);

SELECT ok(
  has_table_privilege('authenticated', 'public.customers', 'SELECT')
  AND has_table_privilege('authenticated', 'public.loyalty_events', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.loyalty_events', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.loyalty_events', 'UPDATE')
  AND NOT has_table_privilege('authenticated', 'public.loyalty_events', 'DELETE')
  AND NOT has_table_privilege('authenticated', 'public.customers', 'INSERT'),
  'staff read the cards; nobody writes a ledger row directly'
);

SELECT ok(
  NOT has_table_privilege('anon', 'public.customers', 'SELECT')
  AND NOT has_table_privilege('anon', 'public.loyalty_events', 'SELECT'),
  'a phone list is never anon-readable'
);

SELECT ok(
  (SELECT bool_and(prosecdef AND proconfig IS NOT NULL)
     FROM pg_proc WHERE proname IN ('loyalty_add_stamp', 'loyalty_redeem')),
  'both write paths are SECURITY DEFINER with a pinned search_path'
);

SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, '{}'::aclitem[])) a
     WHERE p.proname IN ('loyalty_add_stamp', 'loyalty_redeem') AND a.grantee = 0
  )
  AND has_function_privilege('authenticated', 'public.loyalty_add_stamp(uuid,text,text,uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.loyalty_redeem(uuid,text,text,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.loyalty_add_stamp(uuid,text,text,uuid)', 'EXECUTE'),
  'signed-in staff may stamp and redeem; anon may not'
);

SELECT ok(
  EXISTS (SELECT 1 FROM pg_constraint
           WHERE conrelid = 'public.customers'::regclass AND contype = 'u'
             AND pg_get_constraintdef(oid) LIKE '%project_id, phone%'),
  'one card per phone per shop'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'loyalty_redeem') LIKE '%INSUFFICIENT_STAMPS%'
  AND (SELECT prosrc FROM pg_proc WHERE proname = 'loyalty_redeem') LIKE '%sum(stamps)%',
  'the reward is refused below the balance, and the balance is a SUM'
);

SELECT * FROM finish();
ROLLBACK;
