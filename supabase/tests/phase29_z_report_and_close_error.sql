-- phase29_z_report_and_close_error.sql — the Z-report identity and the close message
--
-- 2026-12-08: `net_collected` subtracted only cash/benefitpay refunds. The
-- ledger accepts `other` (and `cancel_and_refund_order` writes it), so an
-- 'other' refund reduced neither bucket and disappeared from net_collected
-- while still sitting in refunded_total. The identity pinned here is:
--   net_collected = cash + benefitpay + unspecified - refunded_total
--
-- Also pinned: a forced close of a DELIVERED-but-unpaid table used to raise
-- `TABLE_HAS_OPEN_ITEMS:0` — active count 0, amount invisible. The message now
-- carries both numbers.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(12);

-- ── fixtures ────────────────────────────────────────────────────────────────
INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES (
  '00000000-0000-0000-0000-000000000000', 'a2900000-0000-0000-0000-000000000001',
  'authenticated', 'authenticated', 'zreport-owner@example.test', '', now(),
  '{"provider":"email","providers":["email"],"provisioned_by":"dokan-admin-api"}', '{}', now(), now()
);

INSERT INTO public.projects (id, name, slug, currency, is_active, subscription_expires_at, created_by)
VALUES ('d2900000-0000-0000-0000-000000000001', 'Z Report', 'z-report-fixture', 'BHD', true,
        now() + interval '10 days', 'a2900000-0000-0000-0000-000000000001');

INSERT INTO public.staff_members (project_id, user_id, role)
VALUES ('d2900000-0000-0000-0000-000000000001', 'a2900000-0000-0000-0000-000000000001', 'owner');

-- The trading day and its start, computed by the product (never hardcode a date:
-- CI runs on another day and the boundary is per-project).
CREATE TEMP TABLE zr_fixture AS
SELECT 'd2900000-0000-0000-0000-000000000001'::uuid AS pid,
       public.business_date('d2900000-0000-0000-0000-000000000001') AS day,
       public.business_day_start(
         'd2900000-0000-0000-0000-000000000001',
         public.business_date('d2900000-0000-0000-0000-000000000001')
       ) AS day_start;

-- Money in, four buckets + one refunded sale.
INSERT INTO public.orders
  (project_id, type, status, total_amount, source, created_at, paid_at, payment_method)
SELECT pid, 'walkin', 'delivered', amount, 'pos', at, at, method
FROM zr_fixture,
     (VALUES (5.000::numeric, day_start + interval '10 hours', 'cash'),
             (3.000, day_start + interval '11 hours', 'benefitpay'),
             (2.000, day_start + interval '12 hours', NULL),
             (6.000, day_start + interval '14 hours', 'cash')
     ) AS v(amount, at, method);

-- An unpaid order is its own bucket, never cash.
INSERT INTO public.orders
  (project_id, type, status, total_amount, source, created_at, paid_at, payment_method)
SELECT pid, 'walkin', 'pending', 4.000, 'qr', day_start + interval '13 hours', NULL, NULL
FROM zr_fixture;

-- The 6.000 cash sale is cancelled AND refunded: it stays in the gross cash
-- bucket and the ledger subtracts it. The ledger row comes FIRST — the
-- orders_cancel_guard refuses a paid cancel without it.
INSERT INTO public.refunds (project_id, order_id, amount, method, reason, created_at)
SELECT o.project_id, o.id, 6.000, 'cash', 'استرجاع', f.day_start + interval '15 hours'
  FROM public.orders o, zr_fixture f
 WHERE o.project_id = f.pid AND o.total_amount = 6.000;

UPDATE public.orders
   SET status = 'cancelled'
 WHERE project_id = (SELECT pid FROM zr_fixture) AND total_amount = 6.000;

-- Two more refunds whose orders are not in this project's day: the ledger is
-- the source, and one of them uses the method that used to vanish.
INSERT INTO public.refunds (project_id, order_id, amount, method, reason, created_at)
SELECT pid, id, 1.000, 'cash', 'استرجاع', day_start + interval '15 hours'
  FROM zr_fixture, public.orders
 WHERE project_id = (SELECT pid FROM zr_fixture) AND total_amount = 5.000;

INSERT INTO public.refunds (project_id, order_id, amount, method, reason, created_at)
SELECT pid, id, 0.500, 'benefitpay', 'استرجاع', day_start + interval '15 hours'
  FROM zr_fixture, public.orders
 WHERE project_id = (SELECT pid FROM zr_fixture) AND total_amount = 3.000;

INSERT INTO public.refunds (project_id, order_id, amount, method, reason, created_at)
SELECT pid, id, 2.000, 'other', 'تحويل بنكي', day_start + interval '15 hours'
  FROM zr_fixture, public.orders
 WHERE project_id = (SELECT pid FROM zr_fixture) AND total_amount = 2.000;

-- ── 1-6. the buckets ───────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'a2900000-0000-0000-0000-000000000001', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claims',
  '{"sub":"a2900000-0000-0000-0000-000000000001","role":"authenticated"}', true);

CREATE TEMP TABLE zr_close AS
SELECT public.close_business_day(
  (SELECT pid FROM zr_fixture),
  'a2900000-0000-0000-0000-000000000001',
  (SELECT day FROM zr_fixture)
) AS r;

SELECT is((SELECT (r ->> 'cash_total')::numeric FROM zr_close), 11.000,
  'cash bucket keeps the gross of the cancelled cash sale');
SELECT is((SELECT (r ->> 'benefitpay_total')::numeric FROM zr_close), 3.000,
  'benefitpay bucket');
SELECT is((SELECT (r ->> 'unspecified_total')::numeric FROM zr_close), 2.000,
  'paid with no method is its own bucket');
SELECT is((SELECT (r ->> 'cancelled_count')::int FROM zr_close), 1,
  'the cancelled paid sale is counted once');
SELECT is((SELECT (r ->> 'unpaid_total')::numeric FROM zr_close), 4.000,
  'the unpaid order is not cash');
SELECT is((SELECT (r ->> 'refunded_total')::numeric FROM zr_close), 9.500,
  'refunded_total sums every method, other included');

-- ── 7-9. net_collected: gross minus EVERY refund ───────────────────────────
SELECT is((SELECT (r ->> 'net_collected')::numeric FROM zr_close), 6.500,
  'net_collected = 11 + 3 + 2 - 9.5 (the other-method refund is subtracted)');

SELECT is(
  (SELECT net_collected FROM public.day_closures
    WHERE project_id = (SELECT pid FROM zr_fixture)
      AND business_day = (SELECT day FROM zr_fixture)),
  6.500,
  'the stored closure carries the same number'
);

SELECT is(
  (public.close_business_day(
     (SELECT pid FROM zr_fixture),
     'a2900000-0000-0000-0000-000000000001',
     (SELECT day FROM zr_fixture)) ->> 'already_closed'),
  'true',
  'a second close returns the stored row instead of re-summing'
);

-- ── 10-12. close_table_session: the amount travels in the error ────────────
INSERT INTO public.tables (id, project_id, number, slug)
VALUES ('e2900000-0000-0000-0000-000000000001',
        'd2900000-0000-0000-0000-000000000001', 1, 'zr-table-1');

INSERT INTO public.table_sessions (id, project_id, table_id, opened_at)
VALUES ('f2900000-0000-0000-0000-000000000001',
        'd2900000-0000-0000-0000-000000000001',
        'e2900000-0000-0000-0000-000000000001',
        (SELECT day_start + interval '16 hours' FROM zr_fixture));

INSERT INTO public.orders
  (project_id, table_id, session_id, type, status, total_amount, source, created_at)
VALUES ('d2900000-0000-0000-0000-000000000001',
        'e2900000-0000-0000-0000-000000000001',
        'f2900000-0000-0000-0000-000000000001',
        'dinein', 'delivered', 5.500, 'qr',
        (SELECT day_start + interval '16 hours' FROM zr_fixture));

SELECT throws_ok(
  $$SELECT public.close_table_session('f2900000-0000-0000-0000-000000000001', NULL, true)$$,
  'check_violation',
  'TABLE_HAS_OPEN_ITEMS:0:5.500',
  'a force close names the unpaid amount even when no order is active'
);

UPDATE public.orders
   SET paid_at = (SELECT day_start + interval '17 hours' FROM zr_fixture),
       payment_method = 'cash'
 WHERE session_id = 'f2900000-0000-0000-0000-000000000001';

SELECT lives_ok(
  $$SELECT public.close_table_session('f2900000-0000-0000-0000-000000000001', NULL, false)$$,
  'the same table closes once the money is collected'
);

SELECT is(
  (public.close_table_session('f2900000-0000-0000-0000-000000000001', NULL, false) ->> 'already_closed'),
  'true',
  'a second close is idempotent'
);

SELECT * FROM finish();
ROLLBACK;
