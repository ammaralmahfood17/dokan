-- ============================================================================
-- Refunds are a record, not an inference
-- 2026-12-05
-- ============================================================================
-- 20261205210000 taught the Z-report to SHOW a cancelled paid sale as a refund,
-- but it inferred the refund from (status = cancelled AND paid_at IS NOT NULL):
-- no row said how the money went back, to whom, or when. A cash refund handed
-- over today for yesterday's sale was therefore booked on YESTERDAY's date (the
-- order's paid_at), and the day it actually left the drawer showed nothing.
--
-- This adds the missing ledger:
--
--   refunds(id, project_id, order_id, amount, method, reason, actor_user_id,
--           created_at)  — UNIQUE on order_id: money goes back exactly once.
--
--   cancel_and_refund_order(order, expected_status, reason, refund_method) —
--   owner/manager only, cancels through the existing state machine (stock +
--   audit) and records the refund in the SAME transaction, so a cancel can never
--   exist without its refund row.
--
--   close_business_day — the refunded bucket now reads this ledger and is dated
--   by refunds.created_at (when the money moved), not by the order.
--
-- Money that was never collected (paid_at IS NULL) produces no refund row; the
-- cancellation alone is correct there.
-- ============================================================================

-- A refund is its own audit event. The old CHECK listed five events and the
-- refund row failed on it, which is exactly the kind of silent coupling a
-- migration should own rather than work around.
alter table public.order_audit_logs drop constraint if exists order_audit_logs_event_check;
alter table public.order_audit_logs add constraint order_audit_logs_event_check
  check (event = any (array['created', 'status_changed', 'cancelled',
                            'payment_collected', 'modified', 'refunded']));

create table if not exists public.refunds (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  amount numeric(14,3) not null check (amount > 0),
  method text not null check (method in ('cash', 'benefitpay', 'other')),
  reason text not null check (char_length(btrim(reason)) between 1 and 300),
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

comment on table public.refunds is
  'Money returned after a sale was collected. One row per order; the Z-report reads this ledger.';

create unique index if not exists refunds_one_per_order on public.refunds (order_id);
create index if not exists refunds_project_created on public.refunds (project_id, created_at desc);
-- phase7 asserts EVERY foreign key in public has a covering index whose first
-- column is the key; actor_user_id -> auth.users had none, so the fresh-database
-- job went red on an otherwise correct migration.
create index if not exists refunds_actor_idx on public.refunds (actor_user_id);

alter table public.refunds enable row level security;

drop policy if exists refunds_read on public.refunds;
create policy refunds_read on public.refunds
  for select using (public.is_project_member(project_id));

revoke all on public.refunds from anon, authenticated;
grant select on public.refunds to authenticated;

create or replace function public.cancel_and_refund_order(
  p_order_id uuid,
  p_expected_status text,
  p_reason text,
  p_refund_method text,
  p_caller_user_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  v_project uuid;
  v_total numeric(14,3);
  v_paid_at timestamptz;
  v_status text;
  v_caller uuid := coalesce(auth.uid(), p_caller_user_id);
  v_reason text := btrim(coalesce(p_reason, ''));
  v_refund_id uuid;
begin
  if v_caller is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select project_id, total_amount, paid_at, status::text
    into v_project, v_total, v_paid_at, v_status
    from public.orders
   where id = p_order_id
   for update;
  if not found then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  if not public.is_project_member_for(v_caller, v_project) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;
  -- Money leaving the drawer is an owner/manager decision, like a void.
  if not public.has_project_role_for(v_caller, v_project, array['owner', 'manager']::text[]) then
    raise exception 'REFUND_REQUIRES_MANAGER' using errcode = '42501';
  end if;
  if char_length(v_reason) < 1 or char_length(v_reason) > 300 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  if v_paid_at is not null and (p_refund_method is null or p_refund_method not in ('cash', 'benefitpay', 'other')) then
    raise exception 'REFUND_METHOD_REQUIRED' using errcode = '22023';
  end if;
  if exists (select 1 from public.refunds r where r.order_id = p_order_id) then
    raise exception 'ALREADY_REFUNDED' using errcode = '22023';
  end if;

  -- The state machine does the work: transition guard, stock restore, audit.
  perform public.advance_order_status(p_order_id, p_expected_status, 'cancelled', v_caller);

  update public.orders
     set cancel_reason = v_reason,
         cancelled_at = now(),
         cancelled_by = v_caller
   where id = p_order_id;

  if v_paid_at is null then
    -- Nothing was collected, so there is nothing to give back.
    return jsonb_build_object('cancelled', true, 'refunded', false);
  end if;

  insert into public.refunds (project_id, order_id, amount, method, reason, actor_user_id)
  values (v_project, p_order_id, v_total, p_refund_method, v_reason, v_caller)
  returning id into v_refund_id;

  insert into public.order_audit_logs
    (order_id, project_id, event, old_status, new_status, actor_user_id, metadata)
  values
    (p_order_id, v_project, 'refunded', v_status, 'cancelled', v_caller,
     jsonb_build_object('amount', v_total, 'method', p_refund_method, 'refund_id', v_refund_id));

  return jsonb_build_object('cancelled', true, 'refunded', true, 'amount', v_total, 'refund_id', v_refund_id);
end;
$function$;

revoke all on function public.cancel_and_refund_order(uuid, text, text, text, uuid) from public, anon;
grant execute on function public.cancel_and_refund_order(uuid, text, text, text, uuid) to authenticated, service_role;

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
  v_refunded numeric(14,3);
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
  -- The window is keyed on WHEN THE MONEY MOVED (paid_at) and falls back to
  -- created_at for an unpaid order. Keying on created_at alone lost the shift that
  -- pays after midnight: an order created 23:50 and collected at 00:20 belonged to
  -- neither closure, so the cash was in no day's total.
  --
  -- A CANCELLED order that was already paid is a REFUND, and it gets its own
  -- bucket instead of disappearing: voiding a paid POS sale used to remove money
  -- from cash/benefitpay/net with no line anywhere saying it went back, so the
  -- drawer and the report could not be reconciled.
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
     and coalesce(paid_at, created_at) >= v_day_start
     and coalesce(paid_at, created_at) < v_day_end;

  -- Refunds are read from their own ledger, not inferred from
  -- (cancelled AND paid): the ledger carries the METHOD and the moment the money
  -- actually went back, so a refund issued today for yesterday's sale lands in
  -- today's report instead of rewriting a closed day.
  select coalesce(sum(r.amount), 0), count(*)::int
    into v_refunded, v_refunded_count
    from public.refunds r
   where r.project_id = p_project_id
     and r.created_at >= v_day_start
     and r.created_at < v_day_end;

  -- Only a CURRENT-day close frees the tables. Closing a past day is a report
  -- correction: the sessions a shift is using right now belong to the day still
  -- running, and closing them here wiped live state while printing yesterday's
  -- numbers (the «أغلق يوم أمس» button made that reachable with one tap).
  v_closed := 0;
  if v_business_day = (now() at time zone 'Asia/Bahrain')::date then
    update public.table_sessions
       set closed_at = now(),
           closed_by = v_caller
     where project_id = p_project_id
       and closed_at is null;
    get diagnostics v_closed = row_count;
  end if;

  insert into public.day_closures
    (project_id, closed_by, business_day, cash_total, benefitpay_total, unspecified_total,
     cancelled_count, unpaid_total, net_total, tables_closed, refunded_total, refunded_count)
  values
    (p_project_id, v_caller, v_business_day, v_cash, v_benefitpay, v_unspecified,
     v_cancelled, v_unpaid, v_net, v_closed, v_refunded, v_refunded_count);

  return jsonb_build_object(
    'business_day', v_business_day,
    'already_closed', false,
    'cash_total', v_cash,
    'benefitpay_total', v_benefitpay,
    'unspecified_total', v_unspecified,
    'cancelled_count', v_cancelled,
    'refunded_total', v_refunded,
    'refunded_count', v_refunded_count,
    'unpaid_total', v_unpaid,
    'net_total', v_net,
    'tables_closed', v_closed
  );
end $function$;

revoke all on function public.close_business_day(uuid, uuid, date) from public, anon;
grant execute on function public.close_business_day(uuid, uuid, date) to authenticated, service_role;
