-- phase30 — SEC-02 (2026-12-31): the business-date trigger function is not callable
-- through PostgREST by a signed-in user any more. Trigger execution does not need the
-- grant (it runs as the table owner), so the trigger must still be there.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(3);

SELECT ok(
  NOT has_function_privilege('authenticated', 'public.set_order_business_date()', 'EXECUTE'),
  'authenticated cannot execute set_order_business_date()'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.set_order_business_date()', 'EXECUTE'),
  'anon cannot execute set_order_business_date()'
);

SELECT ok(
  (SELECT count(*) > 0 FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE p.proname = 'set_order_business_date' AND NOT t.tgisinternal),
  'the trigger is still attached'
);

SELECT * FROM finish();
ROLLBACK;
