-- The trading day ends when the cart does.
--
-- Everything that buckets by day used midnight in Bahrain: the Z-report window,
-- the order-number counter, the void-today guard and the platform rollup. A cart
-- that trades past midnight therefore split one shift across two days: numbers
-- restarted at 00:01, and the cash collected between 00:00 and closing landed in
-- a report of its own — one shift, two reports, two drawers to reconcile.
--
-- Fix: a per-project end-of-day hour (0 = midnight, i.e. today's behaviour).
-- `business_date()` is the ONLY place that offset is applied, and orders carry
-- the resulting date so the number index can be built on the column instead of
-- on an expression that would need the project's setting.

alter table public.projects
  add column if not exists day_end_hour smallint not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'projects_day_end_hour_range') then
    alter table public.projects
      add constraint projects_day_end_hour_range check (day_end_hour between 0 and 23);
  end if;
end $$;

comment on column public.projects.day_end_hour is
  'Hour (Asia/Bahrain) at which the trading day rolls over: 0 = midnight. A cart that closes at 01:30 sets 3 so the shift stays one day.';

-- ── the single source of truth for "which day is this?" ────────────────────
create or replace function public.day_end_hour(p_project_id uuid)
returns smallint
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce((select p.day_end_hour from public.projects p where p.id = p_project_id), 0::smallint)
$$;

create or replace function public.business_date(p_project_id uuid, p_ts timestamptz default now())
returns date
language sql
stable
security definer
set search_path to 'public'
as $$
  select ((p_ts at time zone 'Asia/Bahrain')
          - make_interval(hours => public.day_end_hour(p_project_id)::int))::date
$$;

create or replace function public.business_day_start(p_project_id uuid, p_day date)
returns timestamptz
language sql
stable
security definer
set search_path to 'public'
as $$
  select ((p_day::timestamp
           + make_interval(hours => public.day_end_hour(p_project_id)::int))
          at time zone 'Asia/Bahrain')
$$;

-- NOT anon: the security suite pins "exactly two public functions are
-- anon-executable" (is_project_publicly_available + resolve_table_by_token), and
-- nothing on the public path needs the calendar. The definer functions below call
-- these as their owner.
revoke all on function public.day_end_hour(uuid) from public;
revoke all on function public.business_date(uuid, timestamptz) from public;
revoke all on function public.business_day_start(uuid, date) from public;
grant execute on function public.day_end_hour(uuid) to authenticated, service_role;
grant execute on function public.business_date(uuid, timestamptz) to authenticated, service_role;
grant execute on function public.business_day_start(uuid, date) to authenticated, service_role;

-- ── orders carry their business day ───────────────────────────────────────
alter table public.orders add column if not exists business_date date;

update public.orders o
   set business_date = public.business_date(o.project_id, o.created_at)
 where o.business_date is null;

alter table public.orders alter column business_date set not null;

create or replace function public.set_order_business_date()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  -- Stamped once, at insert: changing day_end_hour later must not re-file orders
  -- that were already numbered and closed under the old boundary.
  if new.business_date is null then
    new.business_date := public.business_date(new.project_id, coalesce(new.created_at, now()));
  end if;
  return new;
end;
$$;

-- A trigger function is called by the FK's owner; PUBLIC must not be able to
-- execute it (the security suite flags any extra PUBLIC grant).
revoke all on function public.set_order_business_date() from public;

drop trigger if exists orders_set_business_date on public.orders;
create trigger orders_set_business_date
  before insert on public.orders
  for each row execute function public.set_order_business_date();

-- Same guarantee as before (one number per project per trading day), now on the
-- stored column so a per-project offset can be part of it.
drop index if exists public.idx_orders_project_number_unique;
create unique index idx_orders_project_number_unique
  on public.orders (project_id, business_date, order_number)
  where service_type is null;

create index if not exists idx_orders_project_business_date
  on public.orders (project_id, business_date desc);

-- ── numbering ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.next_order_number(p_project_id uuid, p_caller_user_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_next integer;
  v_caller uuid;
  v_max integer;
  v_day date := public.business_date(p_project_id);
begin
  v_caller := auth.uid();
  -- 0005: p_caller_user_id is honored ONLY for genuine service_role
  -- backend calls — never inferred when the request is anon.
  if v_caller is null and auth.role() = 'service_role' then
    v_caller := p_caller_user_id;
  end if;
  if v_caller is not null and not public.is_project_member_for(v_caller, p_project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;

  -- The highest number actually used this trading day. Rows written outside the
  -- RPC are invisible to the counter, but never invisible to the unique index.
  select coalesce(max(o.order_number), 0)
    into v_max
    from public.orders o
   where o.project_id = p_project_id
     and o.business_date = v_day;

  insert into public.daily_order_counters (project_id, date, counter)
  values (p_project_id, v_day, greatest(v_max, 0) + 1)
  on conflict (project_id, date)
  do update set counter = greatest(daily_order_counters.counter, excluded.counter - 1) + 1
  returning counter into v_next;

  return v_next;
end;
$function$;

-- ── the Z-report window ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.close_business_day(p_project_id uuid, p_caller_user_id uuid DEFAULT NULL::uuid, p_business_day date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_caller uuid := coalesce(auth.uid(), p_caller_user_id);
  -- The day being closed. Explicit, because a café that trades past midnight and
  -- presses the button at 00:40 used to get a summary of 00:00-00:40 only, and the
  -- evening's turnover appeared in no closure at all. The caller may pass the day
  -- it actually means; the default is the CURRENT trading day (which is yesterday
  -- until day_end_hour passes).
  v_business_day date := coalesce(p_business_day, public.business_date(p_project_id));
  v_day_start timestamptz := public.business_day_start(p_project_id, v_business_day);
  v_day_end timestamptz := public.business_day_start(p_project_id, v_business_day + 1);
  v_existing jsonb;
  v_cash numeric(14,3);
  v_benefitpay numeric(14,3);
  v_unspecified numeric(14,3);
  v_cancelled integer;
  v_refunded numeric(14,3);
  v_ref_cash numeric(14,3);
  v_ref_benefitpay numeric(14,3);
  v_refunded_count integer;
  v_unpaid numeric(14,3);
  v_net numeric(14,3);
  v_closed integer;
begin
  if v_caller is null or not public.has_project_role(p_project_id, array['owner', 'manager']::text[]) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  -- Idempotent per (project, business day): a second press — two managers, or a
  -- reloaded page — used to INSERT another full-day summary over the same orders,
  -- doubling every figure on the report. The existing closure is returned as-is.
  if v_business_day > public.business_date(p_project_id) then
    raise exception 'FUTURE_BUSINESS_DAY' using errcode = '22023';
  end if;

  select to_jsonb(dc) into v_existing
    from public.day_closures dc
   where dc.project_id = p_project_id and dc.business_day = v_business_day;
  if v_existing is not null then
    return v_existing || jsonb_build_object('already_closed', true);
  end if;

  -- The four buckets are mutually exclusive and exhaustive over non-cancelled
  -- orders: paid+cash, paid+benefitpay, paid+no method, not paid. That is the
  -- identity a Z-report exists to satisfy. Cancelled orders are excluded from
  -- every money bucket and counted separately.
  -- The window is keyed on WHEN THE MONEY MOVED (paid_at) and falls back to
  -- created_at for an unpaid order. Keying on created_at alone lost the shift that
  -- pays after midnight: an order created 23:50 and collected at 00:20 belonged to
  -- neither closure, so the cash was in no day's total.
  select coalesce(sum(total_amount) filter (where paid_at is not null and payment_method = 'cash'), 0),
         coalesce(sum(total_amount) filter (where paid_at is not null and payment_method = 'benefitpay'), 0),
         coalesce(sum(total_amount) filter (where paid_at is not null and payment_method is null), 0),
         count(*) filter (where status = 'cancelled')::int,
         coalesce(sum(total_amount) filter (where status <> 'cancelled' and paid_at is null), 0),
         coalesce(sum(total_amount) filter (where status <> 'cancelled' or paid_at is not null), 0)
    into v_cash, v_benefitpay, v_unspecified, v_cancelled, v_unpaid, v_net
    from public.orders
   where project_id = p_project_id
     and service_type is null
     and coalesce(paid_at, created_at) >= v_day_start
     and coalesce(paid_at, created_at) < v_day_end;

  -- Refunds are read from their own ledger, not inferred from
  -- (cancelled AND paid): the ledger carries the METHOD and the moment the money
  -- actually went back, so a refund issued today for yesterday's sale lands in
  -- today's report instead of rewriting a closed day.
  select coalesce(sum(r.amount), 0),
         count(*)::int,
         coalesce(sum(r.amount) filter (where r.method = 'cash'), 0),
         coalesce(sum(r.amount) filter (where r.method = 'benefitpay'), 0)
    into v_refunded, v_refunded_count, v_ref_cash, v_ref_benefitpay
    from public.refunds r
   where r.project_id = p_project_id
     and r.created_at >= v_day_start
     and r.created_at < v_day_end;

  -- Only a CURRENT-day close frees the tables. Closing a past day is a report
  -- correction: the sessions a shift is using right now belong to the day still
  -- running, and closing them here wiped live state while printing yesterday's
  -- numbers (the «أغلق يوم أمس» button made that reachable with one tap).
  v_closed := 0;
  if v_business_day = public.business_date(p_project_id) then
    update public.table_sessions
       set closed_at = now(),
           closed_by = v_caller
     where project_id = p_project_id
       and closed_at is null;
    get diagnostics v_closed = row_count;
  end if;

  insert into public.day_closures
    (project_id, closed_by, business_day, cash_total, benefitpay_total, unspecified_total,
     cancelled_count, unpaid_total, net_total, tables_closed, refunded_total, refunded_count,
     refunded_cash_total, refunded_benefitpay_total, net_collected)
  values
    (p_project_id, v_caller, v_business_day, v_cash, v_benefitpay, v_unspecified,
     v_cancelled, v_unpaid, v_net, v_closed, v_refunded, v_refunded_count,
     coalesce(v_ref_cash, 0), coalesce(v_ref_benefitpay, 0),
       (coalesce(v_cash, 0) - coalesce(v_ref_cash, 0))
     + (coalesce(v_benefitpay, 0) - coalesce(v_ref_benefitpay, 0))
     + coalesce(v_unspecified, 0))
  on conflict (project_id, business_day) do nothing;

  return jsonb_build_object(
    'business_day', v_business_day,
    'already_closed', false,
    'cash_total', v_cash,
    'benefitpay_total', v_benefitpay,
    'unspecified_total', v_unspecified,
    'cancelled_count', v_cancelled,
    'refunded_total', v_refunded,
    'refunded_cash_total', v_ref_cash,
    'refunded_benefitpay_total', v_ref_benefitpay,
    'net_collected',
      (coalesce(v_cash, 0) - coalesce(v_ref_cash, 0))
    + (coalesce(v_benefitpay, 0) - coalesce(v_ref_benefitpay, 0))
    + coalesce(v_unspecified, 0),
    'refunded_count', v_refunded_count,
    'unpaid_total', v_unpaid,
    'net_total', v_net,
    'tables_closed', v_closed
  );
end $function$;

-- ── void-today guard ──────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.orders_cancel_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    -- Collected money may only be un-collected through the refund ledger.
    if old.paid_at is not null and coalesce(old.total_amount, 0) > 0
       and not exists (select 1 from public.refunds r where r.order_id = new.id) then
      raise exception 'REFUND_REQUIRED' using errcode = '42501';
    end if;

    -- An unpaid delivered sale is a sent-back plate: register sales only, today only.
    if old.status = 'delivered' and old.paid_at is null then
      if coalesce(old.source, '') <> 'pos' then
        raise exception 'VOID_NOT_POS' using errcode = '42501';
      end if;
      if old.business_date <> public.business_date(old.project_id) then
        raise exception 'VOID_NOT_TODAY' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$function$;

-- ── platform rollup: buckets by the order's own trading day ───────────────
CREATE OR REPLACE FUNCTION public.super_admin_analytics_rollup(p_hard_cap integer DEFAULT 50000)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with base as (
    select project_id, total_amount, created_at, status, business_date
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
    select to_char(business_date, 'YYYY-MM-DD') as day,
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
$function$;

-- The settings screen updates a column LIST, not the table: authenticated had
-- UPDATE on name/currency/colour/flags/iban only. Without this grant the new
-- field saves nothing and the merchant gets a generic permission error.
grant update (day_end_hour) on public.projects to authenticated;
