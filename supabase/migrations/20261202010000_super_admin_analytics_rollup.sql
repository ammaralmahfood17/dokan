-- M8 (audit 2026-11-30): the super-admin analytics screen fetched every order and order_item
-- row for a 60-day window (up to 20k rows) into a Server Component and aggregated them in JS.
-- As the platform grows that becomes a Vercel timeout/memory failure. This RPC does the rollup in
-- Postgres and returns one jsonb; the page no longer pulls raw rows.
--
-- Keys are the same strings the page already renders (`YYYY-MM-DD` in Asia/Bahrain), so the UI
-- maps onto this without changing its presentation.

create or replace function public.super_admin_analytics_rollup(p_hard_cap int default 50000)
returns jsonb
language sql
security definer
set search_path = public
as $$
  with base as (
    select project_id, total_amount, created_at, status
      from public.orders
     where service_type is null
       and status <> 'cancelled'
     order by created_at desc
     limit p_hard_cap
  ),
  by_project as (
    select project_id,
           coalesce(sum(total_amount), 0)::numeric as revenue,
           count(*)::int as orders,
           max(created_at) as last_active
      from base
     group by project_id
  ),
  by_day as (
    select to_char(created_at at time zone 'Asia/Bahrain', 'YYYY-MM-DD') as day,
           coalesce(sum(total_amount), 0)::numeric as revenue,
           count(*)::int as orders
      from base
     group by 1
  ),
  real_count as (
    select count(*)::int as n
      from public.orders
     where service_type is null
       and status <> 'cancelled'
  )
  select jsonb_build_object(
    'capped', (select n > p_hard_cap from real_count),
    'total_revenue', (select coalesce(sum(total_amount), 0)::numeric from base),
    'total_orders', (select count(*)::int from base),
    'by_project', coalesce(
      (select jsonb_agg(jsonb_build_object(
              'project_id', project_id,
              'revenue', revenue,
              'orders', orders,
              'last_active', last_active)
          order by revenue desc)
         from by_project),
      '[]'::jsonb),
    'by_day', coalesce(
      (select jsonb_agg(jsonb_build_object('day', day, 'revenue', revenue, 'orders', orders)
          order by day)
         from by_day),
      '[]'::jsonb)
  );
$$;

revoke execute on function public.super_admin_analytics_rollup(int) from public, anon, authenticated;
grant execute on function public.super_admin_analytics_rollup(int) to service_role;
