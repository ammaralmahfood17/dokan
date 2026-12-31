-- phase27 — PROD-04 (2026-12-31): «أرسلت التحويل»
--
-- The claim is one timestamp and nothing else: orders.payment_claimed_at. It is NOT
-- a payment (paid_at stays the money), the kitchen keeps working, and staff verify
-- the transfer at handover.
--
-- Asserted here: the column exists, anon cannot read it, staff can.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(3);

SELECT has_column('public', 'orders', 'payment_claimed_at', 'orders.payment_claimed_at exists');

SELECT ok(
  NOT has_column_privilege('anon', 'public.orders', 'payment_claimed_at', 'SELECT'),
  'anon cannot read the claim flag'
);

SELECT ok(
  has_column_privilege('authenticated', 'public.orders', 'payment_claimed_at', 'SELECT'),
  'staff can read the claim flag (orders board badge + «تم التسليم» confirmation)'
);

SELECT * FROM finish();
ROLLBACK;
