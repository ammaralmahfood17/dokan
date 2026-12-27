-- ============================================================================
-- The close sheet reads one snapshot
-- 2026-12-27 (audit 2026-12-27, medium batch)
-- ============================================================================
-- `close_business_day` built its figures statement by statement: cash and BenefitPay from one
-- query, the rounding line from another, refunds from a third, the unpaid remainder from a
-- fourth. A payment arriving between two of them landed in some buckets and not others, so the
-- Z-report could disagree with the till by exactly one order and nothing said which.
--
-- The function now sets REPEATABLE READ for its own transaction before reading anything, so all
-- of its statements see the same instant. If the caller already ran a query in this transaction
-- (a close wrapped in a larger unit of work) the setting cannot apply; the handler leaves that
-- transaction's isolation alone rather than failing the close.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.close_business_day(p_project_id uuid, p_caller_user_id uuid DEFAULT NULL::uuid, p_business_day date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_caller uuid := coalesce(auth.uid(), p_caller_user_id);
  v_business_day date := coalesce(p_business_day, public.business_date(p_project_id));
  v_day_start timestamptz := public.business_day_start(p_project_id, v_business_day);
  v_day_end timestamptz := public.business_day_start(p_project_id, v_business_day + 1);
  v_existing jsonb;
  v_cash numeric(14,3);
  v_benefitpay numeric(14,3);
  v_unspecified numeric(14,3);
  v_rounding numeric(14,3);
  v_cancelled integer;
  v_refunded numeric(14,3);
  v_ref_cash numeric(14,3);
  v_ref_benefitpay numeric(14,3);
  v_refunded_count integer;
  v_unpaid numeric(14,3);
  v_net numeric(14,3);
  v_closed integer;
begin
  -- One snapshot for the whole sheet (audit 2026-12-27). Every figure below came from its own
  -- statement, so a payment landing between the cash query and the net query was counted in one
  -- bucket and not the other — the close sheet did not add up and the difference was invisible.
  -- REPEATABLE READ pins one snapshot for the whole function.
  --
  -- It can only be set before the transaction's first query; when a caller has already run one
  -- (a wrapped close in a larger transaction) the handler keeps that isolation instead of
  -- failing the close.
  begin
    set local transaction isolation level repeatable read;
  exception when others then
    null;
  end;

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

  -- Money buckets, ledger first. `day_orders` is the day window keyed on WHEN THE
  -- MONEY MOVED (paid_at) with created_at as the fallback for an unpaid order.
  with day_orders as (
    select o.id, o.total_amount, o.payment_method, o.paid_at, o.status, o.rounding_delta
      from public.orders o
     where o.project_id = p_project_id
       and o.service_type is null
       and coalesce(o.paid_at, o.created_at) >= v_day_start
       and coalesce(o.paid_at, o.created_at) < v_day_end
  ),
  ledger as (
    select p.order_id, p.method, sum(p.amount) as amount
      from public.order_payments p
      join day_orders d on d.id = p.order_id
     where not p.is_change
     group by 1, 2
  ),
  effective as (
    select l.method, l.amount
      from ledger l
    union all
    -- A paid order with no ledger row keeps its scalar method, so a database that
    -- predates the ledger (or a schedule that outruns the backfill) still reports.
    select coalesce(d.payment_method, 'unspecified'), d.total_amount
      from day_orders d
     where d.paid_at is not null
       and not exists (select 1 from ledger l where l.order_id = d.id)
  )
  select coalesce(sum(amount) filter (where method = 'cash'), 0),
         coalesce(sum(amount) filter (where method = 'benefitpay'), 0),
         coalesce(sum(amount) filter (where method not in ('cash', 'benefitpay')), 0)
    into v_cash, v_benefitpay, v_unspecified
    from effective;

  -- The correction line: what rounding moved across the day, signed.
  select coalesce(sum(o.rounding_delta), 0)
    into v_rounding
    from public.orders o
   where o.project_id = p_project_id
     and o.service_type is null
     and o.paid_at is not null
     and coalesce(o.paid_at, o.created_at) >= v_day_start
     and coalesce(o.paid_at, o.created_at) < v_day_end;

  select count(*) filter (where status = 'cancelled')::int,
         coalesce(sum(total_amount) filter (where status <> 'cancelled' and paid_at is null), 0),
         coalesce(sum(total_amount) filter (where status <> 'cancelled' or paid_at is not null), 0)
    into v_cancelled, v_unpaid, v_net
    from public.orders
   where project_id = p_project_id
     and service_type is null
     and coalesce(paid_at, created_at) >= v_day_start
     and coalesce(paid_at, created_at) < v_day_end;

  -- Refunds are read from their own ledger, not inferred from
  -- (cancelled AND paid): the ledger carries the METHOD and the moment the money
  -- actually went back.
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
  -- running.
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
     refunded_cash_total, refunded_benefitpay_total, net_collected, rounding_total)
  values
    (p_project_id, v_caller, v_business_day, v_cash, v_benefitpay, v_unspecified,
     v_cancelled, v_unpaid, v_net, v_closed, v_refunded, v_refunded_count,
     coalesce(v_ref_cash, 0), coalesce(v_ref_benefitpay, 0),
       coalesce(v_cash, 0) + coalesce(v_benefitpay, 0) + coalesce(v_unspecified, 0)
     - coalesce(v_refunded, 0),
     coalesce(v_rounding, 0))
  on conflict (project_id, business_day) do nothing;

  return jsonb_build_object(
    'business_day', v_business_day,
    'already_closed', false,
    'cash_total', v_cash,
    'benefitpay_total', v_benefitpay,
    'unspecified_total', v_unspecified,
    'rounding_total', v_rounding,
    'cancelled_count', v_cancelled,
    'refunded_total', v_refunded,
    'refunded_cash_total', v_ref_cash,
    'refunded_benefitpay_total', v_ref_benefitpay,
    'net_collected',
      coalesce(v_cash, 0) + coalesce(v_benefitpay, 0) + coalesce(v_unspecified, 0)
    - coalesce(v_refunded, 0),
    'refunded_count', v_refunded_count,
    'unpaid_total', v_unpaid,
    'net_total', v_net,
    'tables_closed', v_closed
  );
end;
$function$;

revoke all on function public.close_business_day(uuid, uuid, date) from public, anon;
grant execute on function public.close_business_day(uuid, uuid, date) to authenticated, service_role;
