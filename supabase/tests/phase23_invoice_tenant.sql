-- phase23 — issuing an invoice is a store-scoped act (audit 2026-12-27 §2)
--
-- `issue_invoice` / `issue_credit_note` run SECURITY DEFINER and read `public.orders` by id,
-- so RLS cannot scope them: the definer owns the table. Their EXECUTE was granted to
-- `authenticated`, which meant any signed-in account holding an order UUID could number a tax
-- invoice — or cancel a sale with a credit note — inside another merchant's books.
--
-- The assertion here is the guard's presence plus the privilege set staying where it was:
-- proving a refusal end-to-end needs two tenants, an order and a forged JWT, which the
-- phase-level fixtures do not build. A guard that is edited out fails this immediately.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(4);

-- ---------------------------------------------------------------- 1 & 2. the guard is in both bodies
SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'issue_invoice') LIKE '%is_project_member%',
  'issue_invoice refuses a caller outside the order''s project'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'issue_credit_note') LIKE '%is_project_member%',
  'issue_credit_note refuses a caller outside the order''s project'
);

-- ---------------------------------------------------------------- 3 & 4. privileges untouched
SELECT ok(
  has_function_privilege('authenticated', 'public.issue_invoice(uuid)', 'EXECUTE'),
  'authenticated can still call issue_invoice (the receipt page needs it)'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.issue_invoice(uuid)', 'EXECUTE'),
  'anon still cannot call issue_invoice directly'
);

SELECT * FROM finish();
ROLLBACK;
