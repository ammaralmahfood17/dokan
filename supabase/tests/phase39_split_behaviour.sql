-- phase39_split_behaviour.sql — what a split actually does to two checks
--
-- Phase 4b. phase38 proves the function is shaped and granted right; this one drives it,
-- because a split moves money, stock ownership and the kitchen's docket in one
-- transaction. Each refusal below is a rule, not a nicety:
--   • the totals move with the lines (never re-priced, never doubled),
--   • each check keeps its own daily number and its own lines,
--   • a paid order cannot be split (collected money would have no owner),
--   • a line the kitchen already holds cannot move (its docket points at the source),
--   • the source must keep at least one line.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(10);

-- The caller is the cashier. The test runs with the service-role CLAIM set and passes the
-- subject explicitly (the path the POS route uses) — the auth schema is owned by
-- supabase_auth_admin and is not writable from a test, so stubbing auth.uid() is refused
-- in CI even though it works on a local superuser.
SELECT set_config('request.jwt.claim.role', 'service_role', true);
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);

-- Same fixture shape phase28 uses: `auth_signup_requires_api_marker` refuses a direct
-- insert unless the row carries the marker the admin provisioning route sets.
INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES (
  '00000000-0000-0000-0000-000000000000', '99999999-9999-4999-8999-999999999999',
  'authenticated', 'authenticated', 'split-cashier@example.test', '', now(),
  '{"provider":"email","providers":["email"],"provisioned_by":"dokan-admin-api"}', '{}', now(), now()
) ON CONFLICT DO NOTHING;

INSERT INTO public.projects (id, name, slug, currency) VALUES
  ('55555555-5555-4555-8555-555555555555', 'Split test', 'split-test', 'BHD');

INSERT INTO public.staff_members (project_id, user_id, role) VALUES
  ('55555555-5555-4555-8555-555555555555', '99999999-9999-4999-8999-999999999999', 'owner');

INSERT INTO public.products (id, project_id, name, price) VALUES
  ('b5000000-0000-4000-8000-000000000001', '55555555-5555-4555-8555-555555555555', 'كبسة', 1.500),
  ('b5000000-0000-4000-8000-000000000002', '55555555-5555-4555-8555-555555555555', 'عصير', 0.500);

INSERT INTO public.orders (id, project_id, business_date, total_amount, order_number, status) VALUES
  ('e5000000-0000-4000-8000-000000000001', '55555555-5555-4555-8555-555555555555', (now() at time zone 'Asia/Bahrain')::date, 3.500, 77, 'preparing'),
  ('e5000000-0000-4000-8000-000000000002', '55555555-5555-4555-8555-555555555555', (now() at time zone 'Asia/Bahrain')::date, 2.000, 78, 'preparing');

INSERT INTO public.order_items (id, order_id, product_id, product_name, quantity, unit_price, status) VALUES
  ('f5000000-0000-4000-8000-000000000001','e5000000-0000-4000-8000-000000000001','b5000000-0000-4000-8000-000000000001','كبسة',2,1.500,'preparing'),
  ('f5000000-0000-4000-8000-000000000002','e5000000-0000-4000-8000-000000000001','b5000000-0000-4000-8000-000000000002','عصير',1,0.500,'preparing'),
  ('f5000000-0000-4000-8000-000000000003','e5000000-0000-4000-8000-000000000002','b5000000-0000-4000-8000-000000000001','كبسة',1,1.500,'preparing'),
  ('f5000000-0000-4000-8000-000000000004','e5000000-0000-4000-8000-000000000002','b5000000-0000-4000-8000-000000000002','عصير',1,0.500,'preparing');

-- `next_order_number` keys the counter on the SHOP's day (Asia/Bahrain), not the
-- session's UTC date: between 21:00 and 24:00 UTC the two differ and this fixture used
-- to seed yesterday's counter, so «order 79» failed every night. Pin the same day the
-- function uses.
--
-- Pin the daily counter so the new check's number is deterministic: orders inserted
-- directly (as above) do not advance it.
INSERT INTO public.daily_order_counters (project_id, date, counter)
VALUES ('55555555-5555-4555-8555-555555555555', (now() at time zone 'Asia/Bahrain')::date, 78)
ON CONFLICT (project_id, date) DO UPDATE SET counter = 78;

CREATE TEMP TABLE split_result (r jsonb) ON COMMIT DROP;

INSERT INTO split_result (r)
SELECT public.split_order(
  'e5000000-0000-4000-8000-000000000001',
  '[{"order_item_id":"f5000000-0000-4000-8000-000000000001","quantity":1},
    {"order_item_id":"f5000000-0000-4000-8000-000000000002","quantity":1}]'::jsonb,
  '99999999-9999-4999-8999-999999999999'
);

SELECT is((SELECT (r->>'total_amount')::numeric FROM split_result), 2.000::numeric,
          'the new check carries exactly what it was given');
SELECT is((SELECT (r->>'source_total')::numeric FROM split_result), 1.500::numeric,
          'the source is re-priced, not guessed');
SELECT is((SELECT (r->>'order_number')::int FROM split_result), 79,
          'the new check takes the next daily number');
SELECT is(
  (SELECT count(*)::int FROM public.order_items WHERE order_id = (SELECT (r->>'id')::uuid FROM split_result)),
  2, 'two lines moved');
SELECT is(
  (SELECT count(*)::int FROM public.order_items WHERE order_id = 'e5000000-0000-4000-8000-000000000001'),
  1, 'the source kept one line');
SELECT is(
  (SELECT quantity FROM public.order_items WHERE id = 'f5000000-0000-4000-8000-000000000001'),
  1, 'and the moved unit left the source line');

SELECT throws_ok(
  'SELECT public.split_order(''e5000000-0000-4000-8000-000000000001'',
     ''[{"order_item_id":"f5000000-0000-4000-8000-000000000001","quantity":5}]''::jsonb,
     ''99999999-9999-4999-8999-999999999999'')',
  '22023', 'QUANTITY_TOO_LARGE',
  'a quantity larger than the line is refused'
);

SELECT throws_ok(
  'SELECT public.split_order(''e5000000-0000-4000-8000-000000000001'',
     ''[{"order_item_id":"f5000000-0000-4000-8000-000000000001","quantity":1}]''::jsonb,
     ''99999999-9999-4999-8999-999999999999'')',
  '22023', 'ORDER_EMPTY',
  'the source cannot be left with no lines'
);

-- The kitchen is holding line 3: its docket points at this order, so it cannot move.
INSERT INTO public.kitchen_tickets (project_id, order_id, round) VALUES
  ('55555555-5555-4555-8555-555555555555', 'e5000000-0000-4000-8000-000000000002', 1);
INSERT INTO public.kitchen_ticket_items (ticket_id, project_id, order_item_id, name, quantity)
SELECT id, '55555555-5555-4555-8555-555555555555',
       'f5000000-0000-4000-8000-000000000003', 'كبسة', 1
  FROM public.kitchen_tickets WHERE order_id = 'e5000000-0000-4000-8000-000000000002';

SELECT throws_ok(
  'SELECT public.split_order(''e5000000-0000-4000-8000-000000000002'',
     ''[{"order_item_id":"f5000000-0000-4000-8000-000000000003","quantity":1}]''::jsonb,
     ''99999999-9999-4999-8999-999999999999'')',
  '22023', 'ITEM_ALREADY_FIRED',
  'a dish the kitchen already has cannot move to another check'
);

UPDATE public.orders
   SET status = 'delivered', paid_at = now()
 WHERE id = 'e5000000-0000-4000-8000-000000000002';

SELECT throws_ok(
  'SELECT public.split_order(''e5000000-0000-4000-8000-000000000002'',
     ''[{"order_item_id":"f5000000-0000-4000-8000-000000000004","quantity":1}]''::jsonb,
     ''99999999-9999-4999-8999-999999999999'')',
  '22023', 'PAID_ORDER_NOT_EDITABLE',
  'a paid order is not splittable — the money would have no owner'
);

SELECT * FROM finish();
ROLLBACK;
