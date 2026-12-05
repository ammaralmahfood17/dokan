-- ============================================================================
-- Z-report: one closure per business day, and the day is explicit
-- 2026-12-05
-- ============================================================================
-- WHY. close_business_day INSERTed a day_closures row unconditionally and the
-- table had no unique key on (project, day), so a second press re-summed the same
-- orders and doubled every figure. It also derived the window from "today at the
-- moment of the press", so a café closing at 00:40 booked 00:00-00:40 and the
-- evening's turnover appeared in no closure at all.
--
-- This migration:
--   * adds day_closures.business_day (Asia/Bahrain date), backfilled from closed_at;
--   * makes (project_id, business_day) unique — the database, not application code;
--   * lets the caller pass the day it means (p_business_day) and RETURNS the
--     existing closure instead of writing a second one;
--   * cascades day_closures when a project is hard-deleted (the row is a derived
--     summary; RESTRICT made tenant teardown impossible).
-- ============================================================================

alter table public.day_closures add column if not exists business_day date;

update public.day_closures
   set business_day = (closed_at at time zone 'Asia/Bahrain')::date
 where business_day is null;

alter table public.day_closures
  alter column business_day set default ((now() at time zone 'Asia/Bahrain')::date);
alter table public.day_closures alter column business_day set not null;

-- One closure per project per business day. If a duplicate already exists (the
-- bug this fixes can have created one), the index would fail; keep the OLDEST row
-- per day (the first report produced) and drop the re-summed copies.
delete from public.day_closures dc
 using public.day_closures older
 where dc.project_id = older.project_id
   and dc.business_day = older.business_day
   and (
     older.closed_at < dc.closed_at
     or (older.closed_at = dc.closed_at and older.id < dc.id)
   );

create unique index if not exists day_closures_one_per_day
  on public.day_closures (project_id, business_day);

alter table public.day_closures drop constraint if exists day_closures_project_id_fkey;
alter table public.day_closures
  add constraint day_closures_project_id_fkey
  foreign key (project_id) references public.projects(id) on delete cascade;

drop function if exists public.close_business_day(uuid, uuid);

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
  -- it actually means; the default is "today in Bahrain".
  v_business_day date := coalesce(p_business_day, (now() at time zone 'Asia/Bahrain')::date);
  v_day_start timestamptz := v_business_day::timestamp at time zone 'Asia/Bahrain';
  v_day_end timestamptz := (v_business_day + 1)::timestamp at time zone 'Asia/Bahrain';
  v_existing jsonb;
  v_cash numeric(14,3);
  v_benefitpay numeric(14,3);
  v_unspecified numeric(14,3);
  v_cancelled integer;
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
  select to_jsonb(dc) into v_existing
    from public.day_closures dc
   where dc.project_id = p_project_id and dc.business_day = v_business_day;
  if v_existing is not null then
    return v_existing || jsonb_build_object('already_closed', true);
  end if;

  -- The four buckets are mutually exclusive and exhaustive over non-cancelled
  -- orders: paid+cash, paid+benefitpay, paid+no method, not paid. That is the
  -- identity a Z-report exists to satisfy. Cancelled orders are excluded from
  -- every money bucket and counted separately (the WHERE therefore does NOT
  -- filter them, or cancelled_count would always read 0).
  select coalesce(sum(total_amount) filter (where status <> 'cancelled' and paid_at is not null and payment_method = 'cash'), 0),
         coalesce(sum(total_amount) filter (where status <> 'cancelled' and paid_at is not null and payment_method = 'benefitpay'), 0),
         coalesce(sum(total_amount) filter (where status <> 'cancelled' and paid_at is not null and payment_method is null), 0),
         count(*) filter (where status = 'cancelled')::int,
         coalesce(sum(total_amount) filter (where status <> 'cancelled' and paid_at is null), 0),
         coalesce(sum(total_amount) filter (where status <> 'cancelled'), 0)
    into v_cash, v_benefitpay, v_unspecified, v_cancelled, v_unpaid, v_net
    from public.orders
   where project_id = p_project_id
     and service_type is null
     and created_at >= v_day_start
     and created_at < v_day_end;

  update public.table_sessions
     set closed_at = now(),
         closed_by = v_caller
   where project_id = p_project_id
     and closed_at is null;
  get diagnostics v_closed = row_count;

  insert into public.day_closures
    (project_id, closed_by, business_day, cash_total, benefitpay_total, unspecified_total,
     cancelled_count, unpaid_total, net_total, tables_closed)
  values
    (p_project_id, v_caller, v_business_day, v_cash, v_benefitpay, v_unspecified,
     v_cancelled, v_unpaid, v_net, v_closed);

  return jsonb_build_object(
    'business_day', v_business_day,
    'already_closed', false,
    'cash_total', v_cash,
    'benefitpay_total', v_benefitpay,
    'unspecified_total', v_unspecified,
    'cancelled_count', v_cancelled,
    'unpaid_total', v_unpaid,
    'net_total', v_net,
    'tables_closed', v_closed
  );
end $function$;

revoke all on function public.close_business_day(uuid, uuid, date) from public, anon;
grant execute on function public.close_business_day(uuid, uuid, date) to authenticated, service_role;
