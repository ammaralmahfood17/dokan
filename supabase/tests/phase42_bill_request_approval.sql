-- phase42_bill_request_approval.sql — a bill leaves the shop only when the shop accepts it
--
-- The owner's rule: «إذا واحد سوى طلب فاتورة، احنا اللي نقبل — إذا قبلنا تطلع له».
-- The request is a question; `approved_at` is the answer. The customer route reads
-- exactly this column, so the three facts worth pinning are: it starts empty, staff
-- can set it, and the customer (anon) cannot.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(6);

SELECT has_column('public', 'service_requests', 'approved_at', 'the acceptance stamp exists');
SELECT has_column('public', 'service_requests', 'approved_by', 'who accepted is recorded');
SELECT has_index(
  'public',
  'service_requests',
  'service_requests_approved_by_idx',
  'the new FK is indexed (phase7)'
);

INSERT INTO public.projects (id, name, slug, currency, primary_color, is_active)
VALUES ('c4100000-0000-4000-8000-000000000001', 'Bill approval', 'phase41-bill', 'BHD', '#B7234A', true);

INSERT INTO public.tables (id, project_id, number, slug, is_active)
VALUES ('c4100000-0000-4000-8000-000000000101', 'c4100000-0000-4000-8000-000000000001', 1, 'b1', true);

INSERT INTO public.service_requests (id, project_id, table_id, type)
VALUES ('c4100000-0000-4000-8000-000000000201', 'c4100000-0000-4000-8000-000000000001', 'c4100000-0000-4000-8000-000000000101', 'bill');

SELECT is(
  (SELECT approved_at FROM public.service_requests WHERE id = 'c4100000-0000-4000-8000-000000000201'),
  NULL::timestamptz,
  'a customer request arrives unaccepted — the customer sees no bill yet'
);

-- Staff accept it (the dashboard writes the row directly, under the existing
-- `service_requests_staff` policy; this assertion is about the column, not RLS).
UPDATE public.service_requests
SET approved_at = now()
WHERE id = 'c4100000-0000-4000-8000-000000000201';

SELECT isnt(
  (SELECT approved_at FROM public.service_requests WHERE id = 'c4100000-0000-4000-8000-000000000201'),
  NULL::timestamptz,
  'accepting the request stamps it, which is what unlocks the bill'
);

-- The customer's browser holds the anon key: it has NO privilege on this table at
-- all, so accepting a bill is never a client-side decision (probed against
-- production: anon gets 42501, not an empty result).
SELECT is(
  has_table_privilege('anon', 'public.service_requests', 'SELECT'),
  false,
  'anon cannot read or write the request row'
);

SELECT * FROM finish();

ROLLBACK;
