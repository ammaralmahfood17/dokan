-- ============================================================================
-- Money settings and the kitchen layout are a manager's call, not every staff member's
-- 2026-12-27 (audit 2026-12-27, medium batch)
-- ============================================================================
-- Both tables were writable by `is_project_member(project_id)` — the rule for "this person
-- works here". That let a waiter change the cash-rounding profile (which moves every rounded
-- total the till records) and delete or rename the kitchen stations (which decides where a
-- ticket prints). Neither is part of taking an order.
--
-- The policies now require owner or manager, the same gate the refund path uses. Reads are
-- unaffected: a cashier still needs to see the rounding rule and the station list to do their
-- job, so only the write side narrows.
-- ============================================================================

-- ---------------------------------------------------------------- cash rounding
drop policy if exists cash_rounding_profiles_member_all on public.cash_rounding_profiles;
drop policy if exists cash_rounding_profiles_member_select on public.cash_rounding_profiles;

create policy cash_rounding_profiles_member_select on public.cash_rounding_profiles
  for select to authenticated
  using (public.is_project_member(project_id));

create policy cash_rounding_profiles_manager_write on public.cash_rounding_profiles
  for all to authenticated
  using (public.has_project_role(project_id, array['owner', 'manager']::text[]))
  with check (public.has_project_role(project_id, array['owner', 'manager']::text[]));

-- ---------------------------------------------------------------- kitchen stations
drop policy if exists kitchen_stations_member_all on public.kitchen_stations;
drop policy if exists kitchen_stations_member_select on public.kitchen_stations;

create policy kitchen_stations_member_select on public.kitchen_stations
  for select to authenticated
  using (public.is_project_member(project_id));

create policy kitchen_stations_manager_write on public.kitchen_stations
  for all to authenticated
  using (public.has_project_role(project_id, array['owner', 'manager']::text[]))
  with check (public.has_project_role(project_id, array['owner', 'manager']::text[]));
