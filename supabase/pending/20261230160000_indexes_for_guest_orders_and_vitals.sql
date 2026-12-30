-- 20261230160000_indexes_for_guest_orders_and_vitals.sql
--
-- Audit P1 (2026-12-30): two read paths had no index for what they filter on.
--
-- #3 `/api/public/my-orders` filters orders by (project_id, guest_id) and orders by
--    created_at — the only related index is orders_session_guest(session_id, guest_id),
--    which cannot serve a query that does not name a session. Measured on production:
--    Seq/Index scan of the project's 3,870 orders with `Rows Removed by Filter: 3870`,
--    ~6.9ms per poll; with this index the same query is 0.7ms.
--
-- #4 `scripts/cwv-report.mjs` (the nightly field-CWV gate) filters web_vitals by
--    created_at over a window and metric IN (…). `web_vitals` indexes (metric,bucket_at)
--    and (path,metric,bucket_at) only — created_at had none. Measured on production:
--    425ms scanning 11,260 rows through web_vitals_path_idx; with (metric, created_at)
--    the planner uses the new index and the query is 39ms.
--
-- Additive, idempotent, no behaviour change.

create index if not exists orders_project_guest_created_idx
  on public.orders (project_id, guest_id, created_at desc);

create index if not exists web_vitals_metric_created_idx
  on public.web_vitals (metric, created_at desc);
