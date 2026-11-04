-- ============================================================================
-- POS payment method lives ON the order so sales can be reported by «نقدي /
-- BenefitPay». The route writes it right after create_order_transactional
-- (best-effort, so a missing column never fails an order), hence nullable and
-- CHECK-constrained rather than NOT NULL.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS + DROP/ADD the CHECK.
-- ============================================================================

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_method text;

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method IS NULL OR payment_method IN ('cash', 'benefitpay'));
