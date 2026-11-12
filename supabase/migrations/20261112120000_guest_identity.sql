-- ============================================================================
-- Guest identity on orders — «مين طلب شنو على الطاولة المشتركة»
-- 2026-11-12
-- ============================================================================
-- WHY THIS EXISTS. Orders are keyed to a table + a daily sequence number only,
-- so five people at one table place five orders that all read «طاولة 3 · #12»
-- and identical orders are indistinguishable. A device-scoped `guest_id` groups
-- one customer's orders (so their own running bill can be computed) and the
-- optional `guest_label` is the human name the staff see on the ticket.
--
-- Written as a follow-up UPDATE by /api/public/order AFTER create_order_transactional,
-- the same best-effort pattern as `orders.payment_method` (the RPC is left
-- untouched), so both columns are nullable and CHECK-constrained rather than
-- NOT NULL. A missing/empty label simply renders as an unattributed order.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS + DROP/ADD the CHECK + CREATE INDEX IF NOT EXISTS.
-- ============================================================================

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS guest_id uuid;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS guest_label text;

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_guest_label_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_guest_label_check
  CHECK (guest_label IS NULL OR char_length(btrim(guest_label)) BETWEEN 1 AND 40);

-- The «حسابي على هذه الطاولة» query: sum a guest's orders within one live
-- session. `session_id` is already indexed alone; adding `guest_id` as a second
-- column keeps that per-guest scan cheap on a busy shared table.
CREATE INDEX IF NOT EXISTS orders_session_guest
  ON public.orders (session_id, guest_id)
  WHERE guest_id IS NOT NULL;
