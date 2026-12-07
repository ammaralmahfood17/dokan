-- ============================================================================
-- "Closed, but still browsable" — a one-switch store state
-- 2026-12-06 (audit F1)
-- ============================================================================
-- MEASURED STATE. `estikana` closed for the day by setting `is_available = false`
-- on all 41 products (15:19: 41/41 unavailable), then re-opened 14 of them by hand
-- at 18:32. There was no store-level "not accepting orders" state:
--   * projects.is_active = false hides the whole storefront (404) — the menu can
--     no longer be browsed, and the merchant must remember to flip it back; and
--   * turning items off one by one leaves the shop "open" with an empty catalog.
--
-- `is_accepting_orders` is the middle state the owner actually uses: the menu and
-- the storefront stay visible, ordering is refused, and the menu says why.
--
-- DEFAULT TRUE + additive: every existing store keeps trading exactly as today.
--
-- NOT part of `is_project_publicly_available()` ON PURPOSE. That RPC is also the
-- gate for the POS (`/api/pos/order`, `/api/pos/cancel`, the edit path). A shop
-- that stops taking QR orders still rings walk-ins at the counter, so the closed
-- flag is checked by the CUSTOMER routes only (public order, waiter, bill).
-- ============================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS is_accepting_orders boolean NOT NULL DEFAULT true;

-- anon reads projects through a COLUMN-SCOPED grant (0000_init §0006). The menu
-- page selects this column, so it has to be in that list or the public read fails.
GRANT SELECT (is_accepting_orders) ON TABLE public.projects TO anon;

-- 0003 grants UPDATE on (name, currency, primary_color, is_active) only, so the
-- settings screen would fail silently without this. RLS (projects_update_owner)
-- still decides WHO may write it.
GRANT UPDATE (is_accepting_orders) ON TABLE public.projects TO authenticated;

COMMENT ON COLUMN public.projects.is_accepting_orders IS
  'false = menu stays browsable, customer ordering/waiter/bill are refused. Distinct from is_active, which hides the store entirely and is also the POS gate. Audit 2026-12-06 (F1).';
