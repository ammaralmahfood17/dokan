-- phase45_autoclose_stale_bill.sql
--
-- F4 (2026-12-30): a bill request left open by an earlier sitting must not block
-- the auto-release of a later sitting on the same table. The open-request count
-- is bounded by the session's opened_at; the pair rule itself is unchanged.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(4);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES (
  'c4500000-0000-4000-8000-000000000009',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'stale-bill@example.test', '',
  now(), '{"provider":"email","providers":["email"],"provisioned_by":"dokan-admin-api"}', '{}', now(), now()
);

INSERT INTO public.projects (id, name, slug, currency, primary_color, is_active)
VALUES ('c4500000-0000-4000-8000-000000000001', 'Stale', 'phase45-stale', 'BHD', '#B7234A', true);

INSERT INTO public.staff_members (project_id, user_id, role)
VALUES ('c4500000-0000-4000-8000-000000000001', 'c4500000-0000-4000-8000-000000000009', 'owner');

INSERT INTO public.tables (id, project_id, number, slug, is_active, qrcode) VALUES
  ('c4500000-0000-4000-8000-000000000101', 'c4500000-0000-4000-8000-000000000001', 1, 's1', true, repeat('d', 32));

SELECT set_config(
  'request.jwt.claims',
  '{"sub":"c4500000-0000-4000-8000-000000000009","role":"authenticated"}',
  true
);
SELECT set_config('request.jwt.claim.sub', 'c4500000-0000-4000-8000-000000000009', true);

-- Earlier sitting: the guest asked for the bill, the staff closed the table by
-- hand without ever tapping «تم». The request is still open.
SELECT public.ensure_table_session(
  'c4500000-0000-4000-8000-000000000001',
  'c4500000-0000-4000-8000-000000000101',
  now() - interval '3 hours'
) IS NOT NULL;

INSERT INTO public.service_requests (id, project_id, table_id, type, created_at)
VALUES ('c4500000-0000-4000-8000-000000000301', 'c4500000-0000-4000-8000-000000000001',
        'c4500000-0000-4000-8000-000000000101', 'bill', now() - interval '2 hours 30 minutes');

UPDATE public.table_sessions
   SET closed_at = now() - interval '2 hours',
       closed_by = 'c4500000-0000-4000-8000-000000000009',
       closed_automatically = false,
       close_reason = 'إغلاق يدوي (اختبار)'
 WHERE table_id = 'c4500000-0000-4000-8000-000000000101'
   AND closed_at IS NULL;

-- New sitting an hour ago: its own bill, paid and confirmed.
SELECT public.ensure_table_session(
  'c4500000-0000-4000-8000-000000000001',
  'c4500000-0000-4000-8000-000000000101',
  now() - interval '1 hour'
) IS NOT NULL;

INSERT INTO public.orders (id, project_id, table_id, total_amount, order_number, status)
VALUES ('c4500000-0000-4000-8000-000000000201', 'c4500000-0000-4000-8000-000000000001',
        'c4500000-0000-4000-8000-000000000101', 3.500, 51, 'delivered');

INSERT INTO public.service_requests (id, project_id, table_id, type)
VALUES ('c4500000-0000-4000-8000-000000000302', 'c4500000-0000-4000-8000-000000000001',
        'c4500000-0000-4000-8000-000000000101', 'bill');

UPDATE public.orders SET paid_at = now() WHERE id = 'c4500000-0000-4000-8000-000000000201';

SELECT is(
  (SELECT closed_at FROM public.table_sessions
    WHERE table_id = 'c4500000-0000-4000-8000-000000000101' ORDER BY opened_at DESC LIMIT 1),
  NULL::timestamptz,
  'its own open bill request still keeps the new sitting from closing'
);

UPDATE public.service_requests
   SET is_resolved = true, approved_at = now()
 WHERE id = 'c4500000-0000-4000-8000-000000000302';

SELECT isnt(
  (SELECT closed_at FROM public.table_sessions
    WHERE table_id = 'c4500000-0000-4000-8000-000000000101' ORDER BY opened_at DESC LIMIT 1),
  NULL::timestamptz,
  'the stale request from the closed sitting does not block the release'
);

SELECT is(
  (SELECT closed_automatically FROM public.table_sessions
    WHERE table_id = 'c4500000-0000-4000-8000-000000000101' ORDER BY opened_at DESC LIMIT 1),
  true,
  'the release is the automatic one'
);

SELECT is(
  (SELECT is_resolved FROM public.service_requests WHERE id = 'c4500000-0000-4000-8000-000000000301'),
  false,
  'the stale request itself is left untouched'
);

SELECT * FROM finish();

ROLLBACK;
