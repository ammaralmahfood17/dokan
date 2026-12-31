-- phase28 — PROD-05 (2026-12-31): the read-only loyalty card link
--
-- customers.card_token_hash holds sha256(32-byte token). Two staff-only RPCs mint
-- and revoke it; the hash column itself is not granted to anyone but the service role.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(7);

SELECT has_column('public', 'customers', 'card_token_hash', 'customers.card_token_hash exists');
SELECT has_column('public', 'customers', 'card_token_revoked_at', 'customers.card_token_revoked_at exists');

SELECT ok(
  (SELECT count(*) = 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'customers'
      AND indexname = 'customers_card_token_hash_uidx'),
  'one live card per hash (unique partial index)'
);

SELECT ok(
  has_function_privilege('authenticated', 'public.loyalty_issue_card_token(uuid, text)', 'EXECUTE'),
  'staff can issue a card link'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.loyalty_issue_card_token(uuid, text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.loyalty_revoke_card_token(uuid, text)', 'EXECUTE'),
  'anon cannot issue or revoke'
);

SELECT ok(
  NOT has_column_privilege('anon', 'public.customers', 'card_token_hash', 'SELECT'),
  'anon cannot read the hash'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'loyalty_issue_card_token')
  LIKE '%is_project_member%',
  'issuing checks membership'
);

SELECT * FROM finish();
ROLLBACK;
