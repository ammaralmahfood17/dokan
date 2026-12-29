-- phase40_table_autoclose.sql — a settled table releases itself
--
-- The rule under test (migrations 20261229090000 + 20261229160000):
-- a session that ASKED for the bill, had that request ACCEPTED by staff («تم»),
-- and has nothing live and nothing unpaid closes itself — no second tap, no 8h
-- wait. 20261229160000 added the acceptance condition, so paying alone no longer
-- frees the table and «تم» alone does not either: the pair does.
--
-- The failure this prevents is the one that started the thread: three guests on
-- one table, each paying their own order; after the last one the table used to
-- stay «بانتظار الفاتورة» until somebody remembered to close it.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(11);

-- ---------------------------------------------------------------------------
-- Fixture: an owner (ensure_table_session authorises the caller), one project and
-- four tables. The auth schema is not writable from a test, so the user row is
-- inserted directly with the marker the admin provisioning route sets.
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES (
  'c4000000-0000-4000-8000-000000000009',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'table-autoclose@dokan.test', '',
  now(),
  '{"provider":"email","providers":["email"],"provisioned_by":"dokan-admin-api"}',
  '{}', now(), now()
);

INSERT INTO public.projects (id, name, slug, currency, primary_color, is_active)
VALUES ('c4000000-0000-4000-8000-000000000001', 'Autoclose', 'phase40-autoclose', 'BHD', '#B7234A', true);

INSERT INTO public.tables (id, project_id, number, slug, is_active, qrcode) VALUES
  ('c4000000-0000-4000-8000-000000000101', 'c4000000-0000-4000-8000-000000000001', 1, 't1', true, repeat('a', 32)),
  ('c4000000-0000-4000-8000-000000000102', 'c4000000-0000-4000-8000-000000000001', 2, 't2', true, repeat('b', 32)),
  ('c4000000-0000-4000-8000-000000000103', 'c4000000-0000-4000-8000-000000000001', 3, 't3', true, repeat('c', 32)),
  ('c4000000-0000-4000-8000-000000000104', 'c4000000-0000-4000-8000-000000000001', 4, 't4', true, repeat('d', 32));

INSERT INTO public.staff_members (project_id, user_id, role)
VALUES ('c4000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000009', 'owner');

SELECT set_config(
  'request.jwt.claims',
  '{"sub":"c4000000-0000-4000-8000-000000000009","role":"authenticated"}',
  true
);

SELECT public.ensure_table_session('c4000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000101', now()) IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Scenario 1 — two guests, bill requested, one has paid: stay open.
-- ---------------------------------------------------------------------------
INSERT INTO public.orders (id, project_id, table_id, total_amount, order_number, status)
VALUES
  ('c4000000-0000-4000-8000-000000000201', 'c4000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000101', 1.500, 41, 'delivered'),
  ('c4000000-0000-4000-8000-000000000202', 'c4000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000101', 2.000, 42, 'delivered');

INSERT INTO public.service_requests (id, project_id, table_id, type)
VALUES ('c4000000-0000-4000-8000-000000000301', 'c4000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000101', 'bill');

UPDATE public.orders SET paid_at = now() WHERE id = 'c4000000-0000-4000-8000-000000000201';

SELECT is(
  (SELECT s.closed_at FROM public.table_sessions s
    WHERE s.table_id = 'c4000000-0000-4000-8000-000000000101'),
  NULL::timestamptz,
  'one of two guests paid — the table is still open'
);

SELECT isnt(
  (SELECT s.bill_requested_at FROM public.table_sessions s
    WHERE s.table_id = 'c4000000-0000-4000-8000-000000000101'),
  NULL::timestamptz,
  'the bill request still lights the whole table'
);

-- ---------------------------------------------------------------------------
-- Scenario 1 (cont.) — the second guest pays. Money alone is not enough since
-- 20261229160000: the staff still has to accept the request.
-- ---------------------------------------------------------------------------
UPDATE public.orders SET paid_at = now() WHERE id = 'c4000000-0000-4000-8000-000000000202';

SELECT is(
  (SELECT s.closed_at FROM public.table_sessions s
    WHERE s.table_id = 'c4000000-0000-4000-8000-000000000101'),
  NULL::timestamptz,
  'paying in full no longer releases the table while the request is open'
);

UPDATE public.service_requests
   SET is_resolved = true, approved_at = now()
 WHERE id = 'c4000000-0000-4000-8000-000000000301';

SELECT isnt(
  (SELECT s.closed_at FROM public.table_sessions s
    WHERE s.table_id = 'c4000000-0000-4000-8000-000000000101'),
  NULL::timestamptz,
  'the «تم» after the payment closes the settled table'
);

SELECT is(
  (SELECT s.closed_automatically FROM public.table_sessions s
    WHERE s.table_id = 'c4000000-0000-4000-8000-000000000101'),
  true,
  'the close is recorded as automatic'
);

SELECT is(
  (SELECT s.closed_by FROM public.table_sessions s
    WHERE s.table_id = 'c4000000-0000-4000-8000-000000000101'),
  NULL::uuid,
  'no staff member is credited with an automatic close'
);

SELECT ok(
  (SELECT s.close_reason FROM public.table_sessions s
    WHERE s.table_id = 'c4000000-0000-4000-8000-000000000101') LIKE '%تلقائي%',
  'the close reason says it was automatic'
);

-- ---------------------------------------------------------------------------
-- Scenario 2 — everything paid up front, nobody asked for the bill: stay open.
-- Two guests may still be sitting there; releasing is the staff's call.
-- ---------------------------------------------------------------------------
SELECT public.ensure_table_session('c4000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000102', now()) IS NOT NULL;

INSERT INTO public.orders (id, project_id, table_id, total_amount, order_number, status, paid_at)
VALUES
  ('c4000000-0000-4000-8000-000000000203', 'c4000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000102', 3.000, 43, 'delivered', now()),
  ('c4000000-0000-4000-8000-000000000204', 'c4000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000102', 1.000, 44, 'delivered', now());

SELECT is(
  (SELECT s.closed_at FROM public.table_sessions s
    WHERE s.table_id = 'c4000000-0000-4000-8000-000000000102'),
  NULL::timestamptz,
  'a fully paid table that never asked for the bill stays open'
);

-- ---------------------------------------------------------------------------
-- Scenario 3 — bill requested, but an order is still in the kitchen: stay open.
-- ---------------------------------------------------------------------------
SELECT public.ensure_table_session('c4000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000103', now()) IS NOT NULL;

INSERT INTO public.orders (id, project_id, table_id, total_amount, order_number, status, paid_at)
VALUES
  ('c4000000-0000-4000-8000-000000000205', 'c4000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000103', 2.250, 45, 'preparing', now());

INSERT INTO public.service_requests (project_id, table_id, type)
VALUES ('c4000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000103', 'bill');

SELECT is(
  (SELECT s.closed_at FROM public.table_sessions s
    WHERE s.table_id = 'c4000000-0000-4000-8000-000000000103'),
  NULL::timestamptz,
  'an order still in the kitchen keeps the table open even after the bill request'
);

-- ---------------------------------------------------------------------------
-- Scenario 4 — paid first, bill requested afterwards: stays open until «تم».
-- ---------------------------------------------------------------------------
SELECT public.ensure_table_session('c4000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000104', now()) IS NOT NULL;

INSERT INTO public.orders (id, project_id, table_id, total_amount, order_number, status, paid_at)
VALUES
  ('c4000000-0000-4000-8000-000000000206', 'c4000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000104', 1.750, 46, 'delivered', now());

INSERT INTO public.service_requests (id, project_id, table_id, type)
VALUES ('c4000000-0000-4000-8000-000000000302', 'c4000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000104', 'bill');

SELECT is(
  (SELECT s.closed_at FROM public.table_sessions s WHERE s.table_id = 'c4000000-0000-4000-8000-000000000104'),
  NULL::timestamptz,
  'a paid table that just asked for the bill waits for the staff'
);

UPDATE public.service_requests
   SET is_resolved = true, approved_at = now()
 WHERE id = 'c4000000-0000-4000-8000-000000000302';

SELECT is(
  (SELECT s.closed_automatically FROM public.table_sessions s
    WHERE s.table_id = 'c4000000-0000-4000-8000-000000000104'),
  true,
  'accepting that request releases the already-paid table'
);

SELECT * FROM finish();

ROLLBACK;
