-- phase47_collect_resolves_bill_request.sql
--
-- Owner flow decision (2026-12-30): collecting the table is the «تم» for the
-- sitting's open bill request — no second tap. The stale request of an earlier
-- sitting is left alone (F4's bound stays).

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(5);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES (
  'c4700000-0000-4000-8000-000000000009',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'collect-resolves@example.test', '',
  now(), '{"provider":"email","providers":["email"],"provisioned_by":"dokan-admin-api"}', '{}', now(), now()
);

INSERT INTO public.projects (id, name, slug, currency, primary_color, is_active)
VALUES ('c4700000-0000-4000-8000-000000000001', 'CollectResolve', 'phase47-collectresolve', 'BHD', '#B7234A', true);

INSERT INTO public.staff_members (project_id, user_id, role)
VALUES ('c4700000-0000-4000-8000-000000000001', 'c4700000-0000-4000-8000-000000000009', 'owner');

INSERT INTO public.tables (id, project_id, number, slug, is_active, qrcode) VALUES
  ('c4700000-0000-4000-8000-000000000101', 'c4700000-0000-4000-8000-000000000001', 1, 'cr1', true, repeat('g', 32)),
  ('c4700000-0000-4000-8000-000000000102', 'c4700000-0000-4000-8000-000000000001', 2, 'cr2', true, repeat('h', 32));

SELECT set_config('request.jwt.claims', '{"sub":"c4700000-0000-4000-8000-000000000009","role":"authenticated"}', true);
SELECT set_config('request.jwt.claim.sub', 'c4700000-0000-4000-8000-000000000009', true);

-- Table 1 — one sitting, an open bill request, one unpaid order.
SELECT public.ensure_table_session(
  'c4700000-0000-4000-8000-000000000001', 'c4700000-0000-4000-8000-000000000101', now()
) IS NOT NULL;

INSERT INTO public.orders (id, project_id, table_id, total_amount, order_number, status)
VALUES ('c4700000-0000-4000-8000-000000000201', 'c4700000-0000-4000-8000-000000000001',
        'c4700000-0000-4000-8000-000000000101', 3.500, 71, 'delivered');

INSERT INTO public.service_requests (id, project_id, table_id, type)
VALUES ('c4700000-0000-4000-8000-000000000301', 'c4700000-0000-4000-8000-000000000001',
        'c4700000-0000-4000-8000-000000000101', 'bill');

SELECT public.collect_table_session(
  (SELECT id FROM public.table_sessions WHERE table_id = 'c4700000-0000-4000-8000-000000000101' ORDER BY opened_at DESC LIMIT 1),
  'cash'
) IS NOT NULL;

SELECT is(
  (SELECT is_resolved FROM public.service_requests WHERE id = 'c4700000-0000-4000-8000-000000000301'),
  true,
  'collecting the table resolves the sitting''s bill request'
);

SELECT is(
  (SELECT closed_automatically FROM public.table_sessions
    WHERE table_id = 'c4700000-0000-4000-8000-000000000101' ORDER BY opened_at DESC LIMIT 1),
  true,
  'the table releases itself once collected (paid + resolved)'
);

-- Table 2 — a stale unresolved request from an earlier sitting, then a fresh one.
SELECT public.ensure_table_session(
  'c4700000-0000-4000-8000-000000000001', 'c4700000-0000-4000-8000-000000000102', now() - interval '3 hours'
) IS NOT NULL;

INSERT INTO public.service_requests (id, project_id, table_id, type, created_at)
VALUES ('c4700000-0000-4000-8000-000000000302', 'c4700000-0000-4000-8000-000000000001',
        'c4700000-0000-4000-8000-000000000102', 'bill', now() - interval '2 hours 30 minutes');

UPDATE public.table_sessions
   SET closed_at = now() - interval '2 hours',
       closed_by = 'c4700000-0000-4000-8000-000000000009',
       closed_automatically = false,
       close_reason = 'إغلاق يدوي (اختبار)'
 WHERE table_id = 'c4700000-0000-4000-8000-000000000102' AND closed_at IS NULL;

SELECT public.ensure_table_session(
  'c4700000-0000-4000-8000-000000000001', 'c4700000-0000-4000-8000-000000000102', now() - interval '1 hour'
) IS NOT NULL;

INSERT INTO public.orders (id, project_id, table_id, total_amount, order_number, status)
VALUES ('c4700000-0000-4000-8000-000000000202', 'c4700000-0000-4000-8000-000000000001',
        'c4700000-0000-4000-8000-000000000102', 2.000, 72, 'delivered');

INSERT INTO public.service_requests (id, project_id, table_id, type)
VALUES ('c4700000-0000-4000-8000-000000000303', 'c4700000-0000-4000-8000-000000000001',
        'c4700000-0000-4000-8000-000000000102', 'bill');

SELECT public.collect_table_session(
  (SELECT id FROM public.table_sessions
    WHERE table_id = 'c4700000-0000-4000-8000-000000000102' AND closed_at IS NULL
    ORDER BY opened_at DESC LIMIT 1),
  'benefitpay'
) IS NOT NULL;

SELECT is(
  (SELECT is_resolved FROM public.service_requests WHERE id = 'c4700000-0000-4000-8000-000000000303'),
  true,
  'the new sitting''s request is resolved by its own collect'
);

SELECT is(
  (SELECT is_resolved FROM public.service_requests WHERE id = 'c4700000-0000-4000-8000-000000000302'),
  false,
  'the earlier sitting''s stale request is left untouched'
);

SELECT isnt(
  (SELECT closed_at FROM public.table_sessions
    WHERE table_id = 'c4700000-0000-4000-8000-000000000102' ORDER BY opened_at DESC LIMIT 1),
  NULL::timestamptz,
  'the new sitting closes even though the stale request is still open'
);

SELECT * FROM finish();

ROLLBACK;
