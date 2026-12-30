-- phase46_credit_note_role.sql
--
-- Audit #6 (2026-12-30): a credit note is the fiscal correction of an invoice and
-- the refund behind it needs owner/manager — so the note requires the same pair,
-- not mere membership.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(3);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES (
  'c4600000-0000-4000-8000-000000000009',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'credit-role@example.test', '',
  now(), '{"provider":"email","providers":["email"],"provisioned_by":"dokan-admin-api"}', '{}', now(), now()
);

INSERT INTO public.projects (id, name, slug, currency, primary_color, is_active)
VALUES ('c4600000-0000-4000-8000-000000000001', 'Credit', 'phase46-credit', 'BHD', '#B7234A', true);

INSERT INTO public.staff_members (project_id, user_id, role)
VALUES ('c4600000-0000-4000-8000-000000000001', 'c4600000-0000-4000-8000-000000000009', 'staff');

INSERT INTO public.orders (id, project_id, total_amount, order_number, status)
VALUES ('c4600000-0000-4000-8000-000000000201', 'c4600000-0000-4000-8000-000000000001', 1.500, 71, 'delivered');

SELECT set_config(
  'request.jwt.claims',
  '{"sub":"c4600000-0000-4000-8000-000000000009","role":"authenticated"}',
  true
);
SELECT set_config('request.jwt.claim.sub', 'c4600000-0000-4000-8000-000000000009', true);

SELECT throws_ok(
  $$ SELECT public.issue_credit_note('c4600000-0000-4000-8000-000000000201', 'سبب') $$,
  '42501',
  'FORBIDDEN',
  'a plain staff member cannot mint a credit note'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'issue_credit_note') LIKE '%has_project_role%',
  'the note is gated by has_project_role'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'issue_credit_note') LIKE '%is_project_member%',
  'the membership guard is kept'
);

SELECT * FROM finish();

ROLLBACK;
