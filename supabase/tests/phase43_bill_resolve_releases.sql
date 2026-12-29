-- phase43_bill_resolve_releases.sql
--
-- The owner's rule: «صاحب المحل يضغط تم والزبون يدفع → الطاولة تصير متاحة، بشرط
-- ما فيه زبون ثاني على نفس الطاولة ما طلب فاتورته بعد».
--
-- The pair matters. Paying alone does not free the table any more, and resolving
-- alone does not either: the release happens when the bill request is resolved
-- AND nothing is live AND nothing is unpaid. Any other combination leaves the
-- table where it is.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(5);

-- A member is needed: ensure_table_session() authorises the caller.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES (
  'c4300000-0000-4000-8000-000000000009',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'resolve-release@example.test', '',
  now(), '{"provider":"email","providers":["email"],"provisioned_by":"dokan-admin-api"}', '{}', now(), now()
);

INSERT INTO public.projects (id, name, slug, currency, primary_color, is_active)
VALUES ('c4300000-0000-4000-8000-000000000001', 'Resolve', 'phase43-resolve', 'BHD', '#B7234A', true);

INSERT INTO public.staff_members (project_id, user_id, role)
VALUES ('c4300000-0000-4000-8000-000000000001', 'c4300000-0000-4000-8000-000000000009', 'owner');

INSERT INTO public.tables (id, project_id, number, slug, is_active, qrcode) VALUES
  ('c4300000-0000-4000-8000-000000000101', 'c4300000-0000-4000-8000-000000000001', 1, 'r1', true, repeat('a', 32)),
  ('c4300000-0000-4000-8000-000000000102', 'c4300000-0000-4000-8000-000000000001', 2, 'r2', true, repeat('b', 32));

SELECT set_config(
  'request.jwt.claims',
  '{"sub":"c4300000-0000-4000-8000-000000000009","role":"authenticated"}',
  true
);

-- ---------------------------------------------------------------------------
-- Table 1 — guest pays FIRST, then the staff accepts the request («تم»).
-- ---------------------------------------------------------------------------
SELECT public.ensure_table_session('c4300000-0000-4000-8000-000000000001', 'c4300000-0000-4000-8000-000000000101', now()) IS NOT NULL;

INSERT INTO public.orders (id, project_id, table_id, total_amount, order_number, status)
VALUES ('c4300000-0000-4000-8000-000000000201', 'c4300000-0000-4000-8000-000000000001', 'c4300000-0000-4000-8000-000000000101', 3.500, 51, 'delivered');

INSERT INTO public.service_requests (id, project_id, table_id, type)
VALUES ('c4300000-0000-4000-8000-000000000301', 'c4300000-0000-4000-8000-000000000001', 'c4300000-0000-4000-8000-000000000101', 'bill');

UPDATE public.orders SET paid_at = now() WHERE id = 'c4300000-0000-4000-8000-000000000201';

SELECT is(
  (SELECT s.closed_at FROM public.table_sessions s WHERE s.table_id = 'c4300000-0000-4000-8000-000000000101'),
  NULL::timestamptz,
  'paying while the request is still open does NOT free the table'
);

UPDATE public.service_requests
   SET is_resolved = true, approved_at = now()
 WHERE id = 'c4300000-0000-4000-8000-000000000301';

SELECT isnt(
  (SELECT s.closed_at FROM public.table_sessions s WHERE s.table_id = 'c4300000-0000-4000-8000-000000000101'),
  NULL::timestamptz,
  'the «تم» after the payment releases the table'
);

SELECT ok(
  (SELECT s.close_reason FROM public.table_sessions s WHERE s.table_id = 'c4300000-0000-4000-8000-000000000101')
    LIKE '%الموظف أكّد%',
  'the reason records that a staff member confirmed the bill'
);

-- ---------------------------------------------------------------------------
-- Table 2 — the second guest has not settled yet: «تم» must not free the table.
-- ---------------------------------------------------------------------------
SELECT public.ensure_table_session('c4300000-0000-4000-8000-000000000001', 'c4300000-0000-4000-8000-000000000102', now()) IS NOT NULL;

INSERT INTO public.orders (id, project_id, table_id, total_amount, order_number, status, paid_at)
VALUES
  ('c4300000-0000-4000-8000-000000000202', 'c4300000-0000-4000-8000-000000000001', 'c4300000-0000-4000-8000-000000000102', 2.000, 52, 'delivered', now()),
  ('c4300000-0000-4000-8000-000000000203', 'c4300000-0000-4000-8000-000000000001', 'c4300000-0000-4000-8000-000000000102', 1.500, 53, 'delivered', NULL);

INSERT INTO public.service_requests (id, project_id, table_id, type)
VALUES ('c4300000-0000-4000-8000-000000000302', 'c4300000-0000-4000-8000-000000000001', 'c4300000-0000-4000-8000-000000000102', 'bill');

UPDATE public.service_requests
   SET is_resolved = true, approved_at = now()
 WHERE id = 'c4300000-0000-4000-8000-000000000302';

SELECT is(
  (SELECT s.closed_at FROM public.table_sessions s WHERE s.table_id = 'c4300000-0000-4000-8000-000000000102'),
  NULL::timestamptz,
  'a second guest who has not paid keeps the table occupied'
);

UPDATE public.orders SET paid_at = now() WHERE id = 'c4300000-0000-4000-8000-000000000203';

SELECT isnt(
  (SELECT s.closed_at FROM public.table_sessions s WHERE s.table_id = 'c4300000-0000-4000-8000-000000000102'),
  NULL::timestamptz,
  'the last guest settling after «تم» frees it'
);

SELECT * FROM finish();

ROLLBACK;
