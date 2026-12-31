-- phase44_collect_tender_and_invoice.sql
--
-- F2 + F3 (2026-12-30): the two paths that flip `paid_at` must write the tender
-- row first (the invoice trigger snapshots order_payments) and must not leave
-- amount_paid at 0. Proven from zero by CI's Fresh database job.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(8);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES (
  'c4400000-0000-4000-8000-000000000009',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'collect-invoice@example.test', '',
  now(), '{"provider":"email","providers":["email"],"provisioned_by":"dokan-admin-api"}', '{}', now(), now()
);

INSERT INTO public.projects (id, name, slug, currency, primary_color, is_active)
VALUES ('c4400000-0000-4000-8000-000000000001', 'Collect', 'phase44-collect', 'BHD', '#B7234A', true);

INSERT INTO public.staff_members (project_id, user_id, role)
VALUES ('c4400000-0000-4000-8000-000000000001', 'c4400000-0000-4000-8000-000000000009', 'owner');

INSERT INTO public.tables (id, project_id, number, slug, is_active, qrcode) VALUES
  ('c4400000-0000-4000-8000-000000000101', 'c4400000-0000-4000-8000-000000000001', 1, 'c1', true, repeat('c', 32));

SELECT set_config(
  'request.jwt.claims',
  '{"sub":"c4400000-0000-4000-8000-000000000009","role":"authenticated"}',
  true
);
SELECT set_config('request.jwt.claim.sub', 'c4400000-0000-4000-8000-000000000009', true);

SELECT public.ensure_table_session(
  'c4400000-0000-4000-8000-000000000001',
  'c4400000-0000-4000-8000-000000000101',
  now()
) IS NOT NULL;

INSERT INTO public.orders (id, project_id, table_id, total_amount, order_number, status) VALUES
  ('c4400000-0000-4000-8000-000000000201', 'c4400000-0000-4000-8000-000000000001',
   'c4400000-0000-4000-8000-000000000101', 2.500, 51, 'delivered'),
  ('c4400000-0000-4000-8000-000000000202', 'c4400000-0000-4000-8000-000000000001',
   'c4400000-0000-4000-8000-000000000101', 0.900, 52, 'delivered');

-- Table collection: the tender row must exist before paid_at is flipped, and
-- amount_paid must stop being 0.
SELECT lives_ok(
  $$ SELECT public.collect_table_session(
       (SELECT id FROM public.table_sessions
         WHERE table_id = 'c4400000-0000-4000-8000-000000000101'
         ORDER BY opened_at DESC LIMIT 1), 'benefitpay') $$,
  'collect_table_session runs for the open sitting'
);

SELECT is(
  (SELECT sum(amount_paid) FROM public.orders WHERE project_id = 'c4400000-0000-4000-8000-000000000001'),
  3.400::numeric,
  'collect keeps amount_paid = total on every order'
);

SELECT is(
  (SELECT count(*) FROM public.order_payments p
     JOIN public.orders o ON o.id = p.order_id
    WHERE o.project_id = 'c4400000-0000-4000-8000-000000000001' AND NOT p.is_change),
  2::bigint,
  'one tender row per collected order'
);

SELECT is(
  (SELECT payload -> 'totals' ->> 'payment_methods' FROM public.invoices
    WHERE order_id = 'c4400000-0000-4000-8000-000000000201'),
  'benefitpay'::text,
  'the invoice carries the payment method of a table collection'
);

SELECT is(
  (SELECT (payload -> 'totals' ->> 'amount_paid')::numeric FROM public.invoices
    WHERE order_id = 'c4400000-0000-4000-8000-000000000201'),
  2.500::numeric,
  'the invoice amount_paid equals the gross of the order'
);

-- Single-order path (counter / unpaid screen).
INSERT INTO public.orders (id, project_id, total_amount, order_number, status) VALUES
  ('c4400000-0000-4000-8000-000000000203', 'c4400000-0000-4000-8000-000000000001', 1.200, 53, 'delivered');

SELECT lives_ok(
  $$ SELECT public.mark_order_paid('c4400000-0000-4000-8000-000000000203', 'cash') $$,
  'mark_order_paid runs for a single order'
);

SELECT is(
  (SELECT payload -> 'totals' ->> 'payment_methods' FROM public.invoices
    WHERE order_id = 'c4400000-0000-4000-8000-000000000203'),
  'cash'::text,
  'the invoice carries the payment method of a single-order collection'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.collect_table_session(uuid,text,numeric)', 'execute')
  AND NOT has_function_privilege('anon', 'public.mark_order_paid(uuid,text)', 'execute'),
  'anon cannot call either money function'
);

SELECT * FROM finish();

ROLLBACK;
