-- ============================================================================
-- «أرسلت التحويل» — PROD-04 (plan v2, 2026-12-31)
-- ============================================================================
-- A guest who paid by bank transfer (table bill OR car pickup) can say so. The
-- claim records ONLY that he said it — `payment_claimed_at` — and changes no
-- payment state: `paid_at` stays NULL, the bill stays open, the kitchen does not
-- stop. Staff check the transfer arrived before they close the table / hand over
-- the car; the «تم التسليم» button asks for that confirmation when this is set.
--
-- One nullable timestamptz. First claim wins (the API only writes where it is
-- NULL), so the timestamp is the moment the customer first said it.
--
-- Staff (authenticated, RLS-scoped) read it for the orders board badge. anon reads
-- nothing — the customer only ever sees the API's {ok} answer.
--
-- Rollback: revoke the grant, drop the column.
-- ============================================================================

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_claimed_at timestamptz;

COMMENT ON COLUMN public.orders.payment_claimed_at IS
  'PROD-04: when the customer said «أرسلت التحويل». NOT a payment — paid_at is the money.';

GRANT SELECT (payment_claimed_at) ON TABLE public.orders TO authenticated;
REVOKE ALL (payment_claimed_at) ON TABLE public.orders FROM anon;
