-- Follow-up to 20261202030000 (F6): the composite-FK-leading-index rule (CI's Fresh-database
-- assertion) requires an index on every foreign key in public. day_closures.project_id references
-- projects and shipped without one.

create index if not exists day_closures_project_id_idx on public.day_closures(project_id);
create index if not exists day_closures_closed_by_idx on public.day_closures(closed_by);
