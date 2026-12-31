-- phase26 — PROD-02b (2026-12-31): car pickup columns + who may read them
--
-- /[slug]/pickup becomes «order for the car»: name + phone (required), plate and a
-- one-line description (optional), payment preference, and the «وصلت» moment in
-- arrived_at. All five are nullable and untouched by the POS / table-QR flows.
--
-- The privacy rule from the plan: no anon SELECT on the customer's data. Staff
-- (authenticated, RLS-scoped to their project) may read the phone/plate — that is
-- what puts the badge and the car on the orders board.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(6);

SELECT has_column('public', 'orders', 'guest_phone', 'orders.guest_phone exists');
SELECT has_column('public', 'orders', 'car_plate', 'orders.car_plate exists');
SELECT has_column('public', 'orders', 'arrived_at', 'orders.arrived_at exists');

SELECT ok(
  NOT has_column_privilege('anon', 'public.orders', 'guest_phone', 'SELECT')
  AND NOT has_column_privilege('anon', 'public.orders', 'car_plate', 'SELECT'),
  'anon cannot read the phone or the plate'
);

SELECT ok(
  has_column_privilege('authenticated', 'public.orders', 'guest_phone', 'SELECT')
  AND has_column_privilege('authenticated', 'public.orders', 'arrived_at', 'SELECT'),
  'staff (authenticated, RLS-scoped) can read the pickup columns'
);

SELECT ok(
  has_column_privilege('anon', 'public.projects', 'address_ar', 'SELECT'),
  'anon can read the store address (shown on the pickup page with a map link)'
);

SELECT * FROM finish();
ROLLBACK;
