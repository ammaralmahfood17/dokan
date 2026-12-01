-- Follow-up to 20261202010000 (M8): the new RPC was created with the default PUBLIC
-- EXECUTE grant and the original REVOKE only named anon/authenticated, so the function was
-- anon-executable for the minutes it lived on production (CI's Fresh-database grant assertion
-- caught it: "exactly two public functions are anon-executable"). Tighten it here; the original
-- file is also corrected so a fresh db reset never re-introduces the grant.

revoke execute on function public.super_admin_analytics_rollup(int) from public, anon, authenticated;
grant execute on function public.super_admin_analytics_rollup(int) to service_role;
