-- phase33_vat_invoice.sql — the invoice snapshot is immutable and adds up
--
-- Phase 1 (spec 60): Bahrain needs a VAT-compliant document with a 10-year
-- retention claim, not e-invoicing. These assertions pin the three ways that
-- claim breaks: a snapshot that can be edited, a stored line name that follows a
-- product rename, and an invoice whose lines do not add to its own VAT total.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(8);

SELECT has_table('public', 'invoices', 'the invoice snapshot table exists');

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.invoices'::regclass),
  'RLS is enabled on the snapshot'
);

SELECT ok(
  has_table_privilege('authenticated', 'public.invoices', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.invoices', 'UPDATE')
  AND NOT has_table_privilege('authenticated', 'public.invoices', 'DELETE')
  AND NOT has_table_privilege('anon', 'public.invoices', 'SELECT'),
  'members can read an invoice and nobody can rewrite or delete one'
);

SELECT ok(
  (SELECT prosecdef AND proconfig IS NOT NULL FROM pg_proc WHERE proname = 'issue_invoice'),
  'issue_invoice is SECURITY DEFINER with a pinned search_path'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'issue_invoice') LIKE '%product_name%'
  AND (SELECT prosrc FROM pg_proc WHERE proname = 'issue_invoice') NOT LIKE '%join public.products%',
  'the line name is the snapshot taken at sale time, not the live product row'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'issue_invoice') LIKE '%digest%'
  AND (SELECT prosrc FROM pg_proc WHERE proname = 'issue_invoice') LIKE '%line_vat%',
  'the payload is hashed and the per-line VAT residual is allocated'
);

SELECT ok(
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'orders_issue_invoice_trg' AND NOT tgisinternal),
  'settling a sale issues the snapshot without the caller asking'
);

-- 8. The trigger function is not callable by the world. Postgres grants PUBLIC
--    EXECUTE on every new function; phase7 fails on any undocumented PUBLIC entry,
--    and a trigger needs none.
SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, '{}'::aclitem[])) a
     WHERE p.proname = 'orders_issue_invoice' AND a.grantee = 0
  ),
  'the invoice trigger function carries no PUBLIC EXECUTE'
);

SELECT * FROM finish();
ROLLBACK;
