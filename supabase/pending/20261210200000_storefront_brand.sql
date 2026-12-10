-- ============================================================================
-- Storefront brand layer — the fields the public menu needs to look like the
-- shop, not like a list (Wave 0, 2026-12-10)
-- ============================================================================
-- MEASURED GAP. The public menu today renders a name, a table number and a
-- price list. A competing product (devmenu.digital, measured 2026-12-10) opens
-- with the shop's cover — logo, tagline, opening hours, a map link and the
-- socials — and every dish card carries calories and allergens. None of those
-- values exist in this schema, so the menu cannot show them at any quality of
-- design work.
--
-- ADDITIVE ONLY. Every column is nullable or defaulted, no policy, grant to a
-- new role, function or trigger is added, and the existing app keeps reading
-- exactly what it read before. Rollback is a plain DROP COLUMN set.
--
-- NOT a data-model change: `allergens` is a free-text array (the merchant types
-- what the kitchen knows), not an FK to a controlled vocabulary. Shipping a
-- fixed list would force a migration per new allergen and would be wrong in
-- Arabic/English ordering anyway.
-- ============================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS tagline       text,
  ADD COLUMN IF NOT EXISTS opening_hours text,
  ADD COLUMN IF NOT EXISTS map_url       text,
  ADD COLUMN IF NOT EXISTS instagram_url text,
  ADD COLUMN IF NOT EXISTS snapchat_url  text,
  ADD COLUMN IF NOT EXISTS tiktok_url    text;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS description_en text,
  ADD COLUMN IF NOT EXISTS extra_info     text,
  ADD COLUMN IF NOT EXISTS calories       integer,
  ADD COLUMN IF NOT EXISTS allergens      text[] NOT NULL DEFAULT '{}';

-- A negative calorie count is a typo, not a value: refuse it at the row.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'products_calories_nonneg'
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_calories_nonneg CHECK (calories IS NULL OR calories >= 0);
  END IF;
END $$;

-- anon reads projects through a COLUMN-SCOPED grant (0000_init stripped the
-- table-level SELECT, 0006 added is_accepting_orders the same way). The public
-- menu selects these columns, so they must be in that list or the whole
-- storefront read fails — not just the new field.
GRANT SELECT (tagline, opening_hours, map_url, instagram_url, snapchat_url, tiktok_url)
  ON TABLE public.projects TO anon;

-- 0003 grants UPDATE on (name, currency, primary_color, is_active) only, so the
-- settings screen would fail silently without this. RLS (projects_update_owner)
-- still decides WHO may write.
GRANT UPDATE (tagline, opening_hours, map_url, instagram_url, snapchat_url, tiktok_url)
  ON TABLE public.projects TO authenticated;

COMMENT ON COLUMN public.projects.tagline IS
  'One line under the shop name on the public menu. NULL = omitted. Wave 0, 2026-12-10.';
COMMENT ON COLUMN public.projects.opening_hours IS
  'Free text, e.g. «الأحد - الخميس 4 م - 2 ص». Not parsed: no opening-hours engine exists yet.';
COMMENT ON COLUMN public.projects.map_url IS
  'https link to the shop on a map (Google/Apple). Rendered as a button, never embedded.';
COMMENT ON COLUMN public.products.description_en IS
  'English description shown when the customer toggles the menu to EN. NULL = the Arabic one.';
COMMENT ON COLUMN public.products.calories IS
  'Per serving, as printed on the menu. NULL = not shown; 0 is a real value (water).';
COMMENT ON COLUMN public.products.allergens IS
  'Free-text allergens (gluten, nuts…), rendered as chips. Empty array = none declared.';
