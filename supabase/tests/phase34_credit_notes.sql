-- phase34_credit_notes.sql — a refund is corrected by its own document
--
-- Phase 1b: a refund reverses money a tax invoice already accounted for, so the
-- correction is a credit note that NAMES the invoice it corrects. These assertions
-- pin the three ways a VAT return would silently go wrong: a note with no
-- reference, two invoices for one order, and an invoice path whose ON CONFLICT no
-- longer matches the unique index (which fails at run time, not at apply time).

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(8);

SELECT ok(
  EXISTS (SELECT 1 FROM information_schema.columns
           WHERE table_name = 'invoices' AND column_name = 'kind')
  AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_kind_ck'),
  'a document is either an invoice or a credit note'
);

SELECT ok(
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_credit_needs_original_ck'),
  'a credit note cannot exist without the invoice it corrects'
);

SELECT ok(
  EXISTS (SELECT 1 FROM pg_indexes
           WHERE tablename = 'invoices' AND indexname = 'invoices_order_kind_uq'
             AND indexdef LIKE '%(order_id, kind)%'),
  'one invoice and one credit note per order, and no more'
);

SELECT ok(
  (SELECT prosecdef AND proconfig IS NOT NULL FROM pg_proc WHERE proname = 'issue_credit_note'),
  'issue_credit_note is SECURITY DEFINER with a pinned search_path'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'issue_credit_note') LIKE '%corrects%'
  AND (SELECT prosrc FROM pg_proc WHERE proname = 'issue_credit_note') LIKE '%original_invoice_id%',
  'the note stores the invoice it corrects, in the payload and as a column'
);

SELECT ok(
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'refunds_issue_credit_note_trg' AND NOT tgisinternal),
  'a refund issues its note without the caller asking'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'issue_invoice') LIKE '%on conflict (order_id, kind)%',
  'the invoice path follows the new conflict target'
);

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.fiscal_exports'::regclass)
  AND has_table_privilege('authenticated', 'public.fiscal_exports', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.fiscal_exports', 'INSERT')
  AND NOT has_table_privilege('anon', 'public.fiscal_exports', 'SELECT'),
  'the export queue is readable by members and writable by nobody'
);

SELECT * FROM finish();
ROLLBACK;
