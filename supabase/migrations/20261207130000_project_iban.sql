-- ============================================================================
-- projects.iban — the account a store collects BenefitPay transfers into
-- 2026-12-07 (ADR 0008)
-- ============================================================================
-- WHY ON THE PROJECT, NOT THE USER. An owner with two carts has two accounts;
-- the QR at the table belongs to the store the customer is sitting in.
--
-- WHY OPTIONAL. The bill screen falls back to cash when it is null, so a store
-- can trade the day it signs up and add the IBAN when it has it. The QR is
-- rendered on the STAFF device (ADR 0008: a phone cannot scan its own screen),
-- so `anon` never needs to read this column — the column-scoped grant below
-- deliberately excludes it.
--
-- SHAPE ONLY AT THE DB EDGE. The regex rejects junk; the mod-97 checksum is in
-- src/lib/benefitpay.ts, because a constraint cannot express it without a
-- function and the app validates before it writes.
-- ============================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS iban text;

ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS projects_iban_check;
ALTER TABLE public.projects
  ADD CONSTRAINT projects_iban_check
  CHECK (iban IS NULL OR iban ~ '^BH[0-9]{2}[A-Z]{4}[0-9A-Z]{14}$');

-- 0003 granted UPDATE on (name, currency, primary_color, is_active) only; the
-- settings screen would fail silently without this. RLS still decides who.
GRANT UPDATE (iban) ON TABLE public.projects TO authenticated;

COMMENT ON COLUMN public.projects.iban IS
  'BenefitPay collection IBAN (22 chars, BH). Rendered into the per-bill QR on the staff device; null = cash only. ADR 0008.';
