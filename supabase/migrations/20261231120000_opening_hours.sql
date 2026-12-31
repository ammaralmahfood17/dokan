-- ============================================================================
-- Opening hours — PROD-02a (plan v2, 2026-12-31)
-- ============================================================================
-- Adds one nullable jsonb column. NULL = no hours configured = always open (the
-- behaviour before this migration). Shape:
--
--   { "periods": [ { "days": [1,2,3,4,5], "open": "09:00", "close": "23:00" } ] }
--
--   days : 0 = Sunday … 6 = Saturday in Asia/Bahrain
--   close < open  ⇒ the period crosses midnight (listed day until 24:00, then the
--                   next day until `close`)
--   several periods per day are allowed (a midday break)
--
-- The gate is enforced server-side in /api/public/order for BOTH the table-QR and
-- the pickup flows; the POS and the waiter/bill requests are untouched. The menu
-- reads the column to show «مغلق حاليًا» instead of letting a customer build a cart
-- that the API will refuse.
--
-- Safe to re-run: everything is IF NOT EXISTS / guarded.
-- Rollback: revoke the two column grants, drop the check, drop the column:
--   REVOKE SELECT (opening_hours) ON public.projects FROM anon;
--   REVOKE UPDATE (opening_hours) ON public.projects FROM authenticated;
--   ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS projects_opening_hours_shape;
--   ALTER TABLE public.projects DROP COLUMN IF EXISTS opening_hours;
-- ============================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS opening_hours jsonb;

-- Shape guard only: jsonb object or NULL. The finer validation (HH:MM, days 0..6)
-- lives in src/lib/opening-hours.ts — a CHECK cannot express it without a function,
-- and a malformed row must never take the storefront down (parseOpeningHours
-- ignores what it cannot read, treating the store as always open).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'projects_opening_hours_shape') THEN
    ALTER TABLE public.projects
      ADD CONSTRAINT projects_opening_hours_shape
      CHECK (opening_hours IS NULL OR jsonb_typeof(opening_hours) = 'object');
  END IF;
END $$;

COMMENT ON COLUMN public.projects.opening_hours IS
  'PROD-02a: { periods: [{days:[0..6], open:"HH:MM", close:"HH:MM"}] } in Asia/Bahrain; NULL = always open.';

-- anon reads projects through a COLUMN-SCOPED grant (0000_init stripped the
-- table-level SELECT, 0006/… added columns one by one). The public menu selects
-- this column to compute «مغلق حاليًا», so it must be in the list or the whole
-- storefront read fails — not just the new field.
GRANT SELECT (opening_hours) ON TABLE public.projects TO anon;

-- 0003 grants UPDATE on (name, currency, primary_color, is_active) only; the
-- settings screen would fail silently without this. RLS (projects_update_owner)
-- still decides WHO may write.
GRANT UPDATE (opening_hours) ON TABLE public.projects TO authenticated;
