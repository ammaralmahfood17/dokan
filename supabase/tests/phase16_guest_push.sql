-- phase16_guest_push.sql — customer pager subscriptions (2026-12-04)
--
-- Runs on a FRESH database in CI (`supabase db reset`, then the pending
-- migration is applied by the database-security job, then `supabase test db`).
--
-- What is protected:
--   * the table + the constraints the send path assumes (unique endpoint, key
--     length bounds, cascading order/project FKs);
--   * neither anon nor authenticated can read or write it. There is no policy on
--     purpose, so RLS must deny by default — this test fails the day someone adds
--     a permissive policy "to make the subscribe page work", which would turn a
--     delivery address into a public table.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(7);

-- ---------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------
SELECT has_table('public', 'guest_push_subscriptions', 'guest_push_subscriptions exists');

SELECT has_column('public', 'guest_push_subscriptions', 'order_id', 'keyed by the order it serves');

SELECT ok(
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'guest_push_endpoint_key'),
  'one subscription per push endpoint (UNIQUE)'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'guest_push_keys_len' AND contype = 'c'
  ),
  'key material is length-bounded in the schema, not only in the route'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.guest_push_subscriptions'::regclass
       AND contype = 'f'
       AND confdeltype = 'c'
  ),
  'rows die with their order (ON DELETE CASCADE)'
);

-- ---------------------------------------------------------------------------
-- Privileges — the whole point of the table having no policies
-- ---------------------------------------------------------------------------
SELECT policies_are('public', 'guest_push_subscriptions', array[]::text[],
  'no policies: RLS denies everything by default');

SELECT ok(
  NOT has_table_privilege('anon', 'public.guest_push_subscriptions', 'SELECT')
  AND NOT has_table_privilege('anon', 'public.guest_push_subscriptions', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.guest_push_subscriptions', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.guest_push_subscriptions', 'INSERT'),
  'anon and authenticated have no read or write path to the subscription table'
);

SELECT * FROM finish();
ROLLBACK;
