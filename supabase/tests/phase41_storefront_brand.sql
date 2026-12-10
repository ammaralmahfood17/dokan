-- phase41_storefront_brand.sql — the cover fields are public, additive, and gated
--
-- Wave 0 (2026-12-10). What these assertions protect:
--   1. the columns exist (the migration is what the UI selects),
--   2. anon can read EXACTLY the cover fields on projects — the storefront read is
--      column-scoped (0000_init stripped the table-level SELECT), so a missing
--      column grant breaks the whole menu rather than one field,
--   3. a merchant can WRITE them (0003 grants UPDATE on a fixed column list),
--   4. calories cannot go negative,
--   5. products' card metadata is readable by anon (table-level SELECT there).

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(7);

SELECT ok(
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'projects'
      AND column_name IN ('tagline','opening_hours','map_url','instagram_url','snapchat_url','tiktok_url')) = 6,
  'projects carries the six cover fields'
);

SELECT ok(
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'products'
      AND column_name IN ('description_en','extra_info','calories','allergens')) = 4,
  'products carries the four card fields'
);

SELECT ok(
  has_column_privilege('anon', 'public.projects', 'tagline', 'SELECT')
  AND has_column_privilege('anon', 'public.projects', 'opening_hours', 'SELECT')
  AND has_column_privilege('anon', 'public.projects', 'map_url', 'SELECT')
  AND has_column_privilege('anon', 'public.projects', 'instagram_url', 'SELECT')
  AND has_column_privilege('anon', 'public.projects', 'snapchat_url', 'SELECT')
  AND has_column_privilege('anon', 'public.projects', 'tiktok_url', 'SELECT'),
  'anon reads every cover field (a missing one breaks the whole storefront select)'
);

SELECT ok(
  NOT has_column_privilege('anon', 'public.projects', 'created_by', 'SELECT'),
  'anon still cannot read created_by — the cover grant did not widen the table'
);

SELECT ok(
  has_column_privilege('authenticated', 'public.projects', 'tagline', 'UPDATE')
  AND has_column_privilege('authenticated', 'public.projects', 'tiktok_url', 'UPDATE')
  AND has_column_privilege('authenticated', 'public.products', 'calories', 'UPDATE'),
  'the owner screens can save the cover and the dish metadata'
);

SELECT ok(
  has_column_privilege('anon', 'public.products', 'calories', 'SELECT')
  AND has_column_privilege('anon', 'public.products', 'allergens', 'SELECT'),
  'anon reads the dish card fields'
);

SELECT throws_ok(
  $$ WITH p AS (
       INSERT INTO public.projects (name, slug, currency, primary_color)
       VALUES ('phase41', 'phase41-storefront-brand', 'BHD', '#1F2320')
       RETURNING id
     )
     INSERT INTO public.products (project_id, name, price, calories)
     SELECT id, 'x', 1, -1 FROM p $$,
  '23514',
  NULL,
  'a negative calorie count is refused by the CHECK'
);

SELECT * FROM finish();

ROLLBACK;
