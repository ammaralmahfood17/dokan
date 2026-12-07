-- phase27_business_day_boundary.sql — the trading day ends where the cart does
--
-- projects.day_end_hour shifts every day bucket (Z-report, numbering, void guard,
-- rollup). The only thing that must never drift is the boundary arithmetic, so it
-- is pinned here with explicit timestamps instead of `now()`: CI runs at whatever
-- hour it feels like.
--
-- 2026-12-07: a cart that closes at 01:30 split one shift across two days — the
-- evening's cash sat in a report of its own and the numbers restarted at 00:01.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(7);

-- Fixture: a project with the default boundary, then the same project at 03:00.
INSERT INTO public.projects (id, name, slug, currency)
VALUES ('00000000-0000-4000-8000-0000000000bd', 'boundary test', 'boundary-test', 'BHD');

SELECT is(
  public.business_date('00000000-0000-4000-8000-0000000000bd', '2026-12-08 00:30+03'),
  '2026-12-08'::date,
  'default 0: 00:30 still belongs to the calendar day it happened on'
);

UPDATE public.projects SET day_end_hour = 3 WHERE id = '00000000-0000-4000-8000-0000000000bd';

SELECT is(
  public.business_date('00000000-0000-4000-8000-0000000000bd', '2026-12-08 00:30+03'),
  '2026-12-07'::date,
  '03:00 boundary: 00:30 belongs to the shift that started yesterday'
);

SELECT is(
  public.business_date('00000000-0000-4000-8000-0000000000bd', '2026-12-08 02:59+03'),
  '2026-12-07'::date,
  '03:00 boundary: 02:59 is still the same shift'
);

SELECT is(
  public.business_date('00000000-0000-4000-8000-0000000000bd', '2026-12-08 03:00+03'),
  '2026-12-08'::date,
  '03:00 boundary: 03:00 starts the new trading day'
);

SELECT is(
  public.business_day_start('00000000-0000-4000-8000-0000000000bd', '2026-12-07'),
  '2026-12-07 03:00+03'::timestamptz,
  'the report window opens at the boundary, not at midnight'
);

-- The trigger is what makes numbering indexable: an order must carry the day it
-- was filed under, decided by created_at and the project's setting.
INSERT INTO public.orders (project_id, created_at)
VALUES ('00000000-0000-4000-8000-0000000000bd', '2026-12-08 01:10+03');

SELECT is(
  (SELECT business_date FROM public.orders
    WHERE project_id = '00000000-0000-4000-8000-0000000000bd' LIMIT 1),
  '2026-12-07'::date,
  'the insert trigger stamps business_date from created_at'
);

-- Numbering restarts per trading day, and continues across midnight inside one.
SELECT is(
  public.next_order_number('00000000-0000-4000-8000-0000000000bd'),
  2,
  'the order filed at 01:10 counted as #1, so the next one is #2'
);

SELECT * FROM finish();
ROLLBACK;
