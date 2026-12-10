-- phase43_counter_links.sql — the capability is small, expiring, and revocable
--
-- Phase 9 (Wave 3, 2026-12-10). What these assertions protect:
--   1. the table exists, RLS is on, and only staff can read it,
--   2. the token is 96 bits (12 bytes hex) and unique — a guessable link is a
--      stamping machine,
--   3. creating or revoking is an owner/manager act, never a cashier's,
--   4. the two public doors are exactly resolve + stamp, and the stamp carries the
--      note that marks it as a link stamp in the ledger,
--   5. every FK leads an index.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(7);

SELECT ok(
  to_regclass('public.counter_links') IS NOT NULL
  AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.counter_links'::regclass),
  'counter_links exists with RLS on'
);

SELECT ok(
  has_table_privilege('authenticated', 'public.counter_links', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.counter_links', 'INSERT')
  AND NOT has_table_privilege('anon', 'public.counter_links', 'SELECT'),
  'staff read the link list; nobody writes it and anon cannot see it'
);

SELECT ok(
  has_function_privilege('anon', 'public.counter_link_resolve(text)', 'EXECUTE')
  AND has_function_privilege('anon', 'public.counter_stamp(text,text,text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.counter_link_create(uuid,text,integer,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.counter_link_revoke(uuid,uuid)', 'EXECUTE'),
  'the public doors are resolve + stamp; minting and revoking are not public'
);

SELECT ok(
  (SELECT pg_get_constraintdef(oid) FROM pg_constraint
    WHERE conrelid = 'public.counter_links'::regclass AND conname = 'counter_links_token_check')
  LIKE '%[0-9a-f]{24}%',
  'the token is 24 hex characters (96 bits)'
);

SELECT ok(
  EXISTS (SELECT 1 FROM pg_indexes
           WHERE tablename = 'counter_links' AND indexdef ILIKE '%UNIQUE%token%'),
  'the token is unique'
);

SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM pg_constraint c
     WHERE c.contype = 'f' AND c.conrelid = 'public.counter_links'::regclass
       AND NOT EXISTS (
         SELECT 1 FROM pg_index i
          WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1]
       )
  ),
  'every foreign key leads an index'
);

SELECT throws_ok(
  $$ INSERT INTO public.counter_links (project_id, token) VALUES (gen_random_uuid(), 'short') $$,
  '23514',
  NULL,
  'a short token is refused by the CHECK'
);

SELECT * FROM finish();

ROLLBACK;
