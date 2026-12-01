-- F6 (audit 2026-11-30): end-of-day close (Z-report). No row is ever deleted — the closure
-- is a summary record and the sessions are merely closed; every order stays for analytics/audit.

create table if not exists public.day_closures (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  closed_at timestamptz not null default now(),
  closed_by uuid,
  cash_total numeric(14,3) not null default 0,
  benefitpay_total numeric(14,3) not null default 0,
  cancelled_count integer not null default 0,
  unpaid_total numeric(14,3) not null default 0,
  net_total numeric(14,3) not null default 0,
  tables_closed integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.day_closures enable row level security;
drop policy if exists day_closures_member_select on public.day_closures;
create policy day_closures_member_select on public.day_closures
  for select to authenticated
  using (public.is_project_member(project_id));

create or replace function public.close_business_day(
  p_project_id uuid,
  p_caller_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := coalesce(auth.uid(), p_caller_user_id);
  v_day_start timestamptz := ((now() at time zone 'Asia/Bahrain')::date)::timestamp at time zone 'Asia/Bahrain';
  v_day_end timestamptz := (((now() at time zone 'Asia/Bahrain')::date + 1))::timestamp at time zone 'Asia/Bahrain';
  v_cash numeric(14,3);
  v_benefitpay numeric(14,3);
  v_cancelled integer;
  v_unpaid numeric(14,3);
  v_net numeric(14,3);
  v_closed integer;
begin
  if v_caller is null or not public.has_project_role(p_project_id, array['owner', 'manager']::text[]) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select coalesce(sum(total_amount) filter (where payment_method = 'cash' and status <> 'cancelled'), 0),
         coalesce(sum(total_amount) filter (where payment_method = 'benefitpay' and status <> 'cancelled'), 0),
         count(*) filter (where status = 'cancelled')::int,
         coalesce(sum(total_amount) filter (where status <> 'cancelled' and paid_at is null), 0),
         coalesce(sum(total_amount) filter (where status <> 'cancelled'), 0)
    into v_cash, v_benefitpay, v_cancelled, v_unpaid, v_net
    from public.orders
   where project_id = p_project_id
     and service_type is null
     and created_at >= v_day_start
     and created_at < v_day_end;

  -- Close every open session for the shift. Unpaid/active money is NOT silently dropped: the
  -- ledger keeps every order and the closure records unpaid_total for the morning handover.
  update public.table_sessions
     set closed_at = now(),
         closed_by = v_caller
   where project_id = p_project_id
     and closed_at is null;
  get diagnostics v_closed = row_count;

  insert into public.day_closures
    (project_id, closed_by, cash_total, benefitpay_total, cancelled_count, unpaid_total, net_total, tables_closed)
  values
    (p_project_id, v_caller, v_cash, v_benefitpay, v_cancelled, v_unpaid, v_net, v_closed);

  return jsonb_build_object(
    'cash_total', v_cash,
    'benefitpay_total', v_benefitpay,
    'cancelled_count', v_cancelled,
    'unpaid_total', v_unpaid,
    'net_total', v_net,
    'tables_closed', v_closed
  );
end;
$$;

revoke execute on function public.close_business_day(uuid, uuid) from public, anon;
grant execute on function public.close_business_day(uuid, uuid) to authenticated, service_role;
