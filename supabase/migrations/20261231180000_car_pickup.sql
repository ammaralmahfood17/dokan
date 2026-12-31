-- ============================================================================
-- Car pickup — PROD-02b (plan v2, 2026-12-31)
-- ============================================================================
-- /[slug]/pickup stops being «order ahead and collect at the counter» and becomes
-- «order for the car»: the customer gives a name + phone (mandatory), the plate and
-- a one-line description of the car (optional), and a payment preference. When he
-- parks he taps «وصلت» — the kitchen gets a push and the order row carries the
-- moment (arrived_at) so the board can badge it.
--
-- Five additive, nullable columns on orders. The POS and the table-QR flow never
-- write them (they stay NULL), so «this is a car order» is exactly
-- `type = 'walkin' AND service_type IS NULL AND guest_phone IS NOT NULL`.
--
-- Privacy: `anon` has NO privilege on public.orders at all (verified: only
-- `authenticated` holds 31 column-level SELECTs). The staff read these columns
-- through the authenticated role, still scoped by the table's RLS to their own
-- project — that is what puts the plate on the «الزبون وصل» badge.
--
-- Rollback: drop the four CHECKs, revoke the staff grant, drop the columns.
-- ============================================================================

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS guest_phone text,
  ADD COLUMN IF NOT EXISTS car_plate text,
  ADD COLUMN IF NOT EXISTS car_description text,
  ADD COLUMN IF NOT EXISTS payment_preference text,
  ADD COLUMN IF NOT EXISTS arrived_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_payment_preference_check') THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_payment_preference_check
      CHECK (payment_preference IS NULL OR payment_preference IN ('cash', 'benefitpay'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_guest_phone_len') THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_guest_phone_len
      CHECK (guest_phone IS NULL OR char_length(guest_phone) BETWEEN 6 AND 20);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_car_plate_len') THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_car_plate_len
      CHECK (car_plate IS NULL OR char_length(car_plate) <= 16);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_car_description_len') THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_car_description_len
      CHECK (car_description IS NULL OR char_length(car_description) <= 80);
  END IF;
END $$;

COMMENT ON COLUMN public.orders.guest_phone IS
  'PROD-02b: car-pickup contact phone (digits only, 6–20). NULL for table/POS orders.';
COMMENT ON COLUMN public.orders.car_plate IS
  'PROD-02b: car plate as typed (≤16 chars). Optional — the staff match the car by it.';
COMMENT ON COLUMN public.orders.car_description IS
  'PROD-02b: one line, e.g. «كامري بيضاء» (≤80). Optional.';
COMMENT ON COLUMN public.orders.payment_preference IS
  'PROD-02b: the customer''s stated preference (cash | benefitpay). NOT a payment — money is still collected at the car.';
COMMENT ON COLUMN public.orders.arrived_at IS
  'PROD-02b: when the customer tapped «وصلت». Set once (idempotent); NULL = not arrived.';

-- Staff read the new columns for the orders board (badge + phone). Column-level, like
-- the other 31: RLS on public.orders still restricts rows to the caller's project.
GRANT SELECT (guest_phone, car_plate, car_description, payment_preference, arrived_at)
  ON TABLE public.orders TO authenticated;

-- Belt and braces: nobody anonymous may read any of them.
REVOKE ALL (guest_phone, car_plate, car_description, payment_preference, arrived_at)
  ON TABLE public.orders FROM anon;

-- The pickup page shows the store's address under the header with a map button
-- (plan: «address_ar مع زر خريطة يتولد منه»). anon reads projects column-by-column,
-- so address_ar has to join the list or the storefront read breaks.
GRANT SELECT (address_ar) ON TABLE public.projects TO anon;
