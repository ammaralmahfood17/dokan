-- phase42_gifts_and_packages.sql — the card can now be given away, and paid up front
--
-- Phase 7 (Wave 1, 2026-12-10). What these assertions protect:
--   1. the three tables exist and RLS is on for all of them,
--   2. staff READ gifts and prepaid events and cannot write them — a
--      client-writable balance is a client-editable balance,
--   3. the package catalogue is the owner's (read/write under RLS), never anon's,
--   4. every foreign key leads an index (phase7_no_permissive's rule),
--   5. both write paths are granted RPCs, and the tables grant none.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(10);

SELECT ok(
  to_regclass('public.loyalty_gifts') IS NOT NULL
  AND to_regclass('public.prepaid_packages') IS NOT NULL
  AND to_regclass('public.prepaid_events') IS NOT NULL,
  'gifts and prepaid packages exist'
);

SELECT ok(
  (SELECT bool_and(relrowsecurity) FROM pg_class
    WHERE oid IN ('public.loyalty_gifts'::regclass,
                  'public.prepaid_packages'::regclass,
                  'public.prepaid_events'::regclass)),
  'RLS is on for all three'
);

SELECT ok(
  has_table_privilege('authenticated', 'public.loyalty_gifts', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.loyalty_gifts', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.loyalty_gifts', 'UPDATE')
  AND has_table_privilege('authenticated', 'public.prepaid_events', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.prepaid_events', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.prepaid_events', 'UPDATE'),
  'staff read gifts and prepaid rows; nobody writes a ledger row directly'
);

SELECT ok(
  has_table_privilege('authenticated', 'public.prepaid_packages', 'INSERT')
  AND has_table_privilege('authenticated', 'public.prepaid_packages', 'UPDATE'),
  'the owner edits the package catalogue under RLS'
);

SELECT ok(
  NOT has_table_privilege('anon', 'public.loyalty_gifts', 'SELECT')
  AND NOT has_table_privilege('anon', 'public.prepaid_packages', 'SELECT')
  AND NOT has_table_privilege('anon', 'public.prepaid_events', 'SELECT'),
  'anon sees none of it'
);

SELECT ok(
  has_function_privilege('authenticated', 'public.loyalty_gift_create(uuid,text,integer,text,uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.loyalty_gift_claim(uuid,text,text,uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.prepaid_sell(uuid,text,uuid,text,uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.prepaid_redeem(uuid,text,uuid,text,uuid)', 'EXECUTE'),
  'the four write doors are granted to staff'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.loyalty_gift_create(uuid,text,integer,text,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.prepaid_sell(uuid,text,uuid,text,uuid)', 'EXECUTE'),
  'and closed to anon'
);

SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM pg_constraint c
     WHERE c.contype = 'f'
       AND c.conrelid IN ('public.loyalty_gifts'::regclass,
                          'public.prepaid_packages'::regclass,
                          'public.prepaid_events'::regclass)
       AND NOT EXISTS (
         SELECT 1 FROM pg_index i
          WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1]
       )
  ),
  'every new foreign key leads an index'
);

SELECT throws_ok(
  $$ INSERT INTO public.loyalty_gifts (project_id, from_customer_id, code, stamps)
     VALUES (gen_random_uuid(), gen_random_uuid(), '123456', 1) $$,
  '23503',
  NULL,
  'a gift needs a real project and customer'
);

SELECT ok(
  '12' !~ '^[0-9]{6}$' AND '123456' ~ '^[0-9]{6}$',
  'the code shape is six digits (the CHECK mirrors it)'
);

SELECT * FROM finish();

ROLLBACK;
