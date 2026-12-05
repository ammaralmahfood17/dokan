-- ============================================================================
-- Z-report correctness: record HOW money was collected, and bucket by it
-- 2026-12-05
-- ============================================================================
-- WHY. close_business_day bucketed cash/benefitpay purely on orders.payment_method,
-- but the two collection paths (collect_table_session, mark_order_paid) only set
-- paid_at — they never wrote a method. Measured on production: a day with
-- net 8.200 / unpaid 3.400 reported cash 0.000 and benefitpay 0.000, i.e. 4.800
-- BHD of collected money sat in NO bucket and cash + benefitpay + unpaid did not
-- reconcile to net.
--
-- The fix has two halves:
--   1. the collection RPCs accept the method the cashier took (cash | benefitpay);
--   2. the report buckets on paid_at + that method, and reports a fourth bucket
--      (unspecified_total) for money collected before this migration, so the
--      identity cash + benefitpay + unspecified + unpaid = net holds for every day.
--
-- Signature note: adding an optional parameter creates an OVERLOAD, not a
-- replacement, and a named-argument call would then be ambiguous — so the old
-- 1-arg functions are dropped first (their grants are re-issued below).
-- ============================================================================

alter table public.day_closures
  add column if not exists unspecified_total numeric(14,3) not null default 0;

-- ---------------------------------------------------------------------------
-- 1. collect_table_session — settle every unpaid order of a session, with method
-- ---------------------------------------------------------------------------
drop function if exists public.collect_table_session(uuid);

create or replace function public.collect_table_session(
  p_session_id uuid,
  p_payment_method text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_project uuid;
  v_count integer := 0;
  v_amount numeric := 0;
  v_method text := nullif(btrim(coalesce(p_payment_method, '')), '');
  r record;
begin
  if v_method is not null and v_method not in ('cash', 'benefitpay') then
    raise exception 'INVALID_PAYMENT_METHOD' using errcode = '22023';
  end if;

  select project_id into v_project from public.table_sessions where id = p_session_id;
  if v_project is null then
    raise exception 'SESSION_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if not public.is_project_member(v_project) then
    raise exception 'NOT_AUTHORIZED' using errcode = 'insufficient_privilege';
  end if;

  for r in
    update public.orders
       set paid_at = now(),
           -- A method already recorded at creation (POS) wins over a null collect.
           payment_method = coalesce(v_method, payment_method)
     where session_id = p_session_id
       and paid_at is null
       and status <> 'cancelled'
       and service_type is null
    returning id, total_amount, payment_method
  loop
    v_count := v_count + 1;
    v_amount := v_amount + coalesce(r.total_amount, 0);
    insert into public.order_audit_logs (order_id, project_id, event, actor_user_id, metadata)
    values (r.id, v_project, 'payment_collected', auth.uid(),
            jsonb_build_object('amount', r.total_amount, 'session_id', p_session_id,
                               'payment_method', r.payment_method));
  end loop;

  return jsonb_build_object('marked', v_count, 'amount', v_amount, 'payment_method', v_method);
end $$;

revoke all on function public.collect_table_session(uuid, text) from public;
grant execute on function public.collect_table_session(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. mark_order_paid — settle ONE order, with method
-- ---------------------------------------------------------------------------
drop function if exists public.mark_order_paid(uuid);

create or replace function public.mark_order_paid(
  p_order_id uuid,
  p_payment_method text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_method text := nullif(btrim(coalesce(p_payment_method, '')), '');
begin
  if v_method is not null and v_method not in ('cash', 'benefitpay') then
    raise exception 'INVALID_PAYMENT_METHOD' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if not public.is_project_member(v_order.project_id) then
    raise exception 'NOT_AUTHORIZED' using errcode = 'insufficient_privilege';
  end if;
  if v_order.service_type is not null then
    raise exception 'NOT_A_CONSUMPTION_ORDER' using errcode = 'check_violation';
  end if;
  if v_order.status = 'cancelled' then
    raise exception 'ORDER_CANCELLED' using errcode = 'check_violation';
  end if;

  if v_order.paid_at is not null then
    -- Already collected: keep the original fact, but fill a missing method if
    -- the caller now knows it (a null method is why the report had a hole).
    if v_order.payment_method is null and v_method is not null then
      update public.orders set payment_method = v_method where id = p_order_id
      returning payment_method into v_order.payment_method;
    end if;
    return jsonb_build_object('id', v_order.id, 'paid_at', v_order.paid_at,
                              'amount', v_order.total_amount, 'already_paid', true,
                              'payment_method', v_order.payment_method);
  end if;

  update public.orders
     set paid_at = now(),
         payment_method = coalesce(v_method, payment_method)
   where id = p_order_id
  returning paid_at, payment_method into v_order.paid_at, v_order.payment_method;

  insert into public.order_audit_logs (order_id, project_id, event, actor_user_id, metadata)
  values (p_order_id, v_order.project_id, 'payment_collected', auth.uid(),
          jsonb_build_object('amount', v_order.total_amount, 'scope', 'order',
                             'session_id', v_order.session_id,
                             'payment_method', v_order.payment_method));

  return jsonb_build_object('id', v_order.id, 'paid_at', v_order.paid_at,
                            'amount', v_order.total_amount, 'already_paid', false,
                            'payment_method', v_order.payment_method);
end $$;

revoke all on function public.mark_order_paid(uuid, text) from public;
grant execute on function public.mark_order_paid(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. close_business_day — four reconciling buckets instead of two holes
-- ---------------------------------------------------------------------------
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
  v_unspecified numeric(14,3);
  v_cancelled integer;
  v_unpaid numeric(14,3);
  v_net numeric(14,3);
  v_closed integer;
begin
  if v_caller is null or not public.has_project_role(p_project_id, array['owner', 'manager']::text[]) then
    raise exception 'not authorized' using errcode = '42501';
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
    (project_id, closed_by, cash_total, benefitpay_total, unspecified_total,
     cancelled_count, unpaid_total, net_total, tables_closed)
  values
    (p_project_id, v_caller, v_cash, v_benefitpay, v_unspecified,
     v_cancelled, v_unpaid, v_net, v_closed);

  return jsonb_build_object(
    'cash_total', v_cash,
    'benefitpay_total', v_benefitpay,
    'unspecified_total', v_unspecified,
    'cancelled_count', v_cancelled,
    'unpaid_total', v_unpaid,
    'net_total', v_net,
    'tables_closed', v_closed
  );
end $$;
