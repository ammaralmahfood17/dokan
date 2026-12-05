-- ============================================================================
-- Money guards: a paid sale cannot be cancelled without its refund row
-- 2026-12-05
-- ============================================================================
-- Second audit pass (4 reviewers, 41 findings). This file closes the three that
-- let money leave the books:
--
--   1. A PAID order cancelled through `advance_order_status` /
--      `cancel_order_with_reason` (both granted to `authenticated`, neither
--      reading `paid_at`) wrote NO refund row. Proven live: cancelled, still
--      paid, refund_rows = 0, and the day report lost the amount from every
--      bucket. Fixed with a BEFORE UPDATE trigger on orders — the one place
--      every caller passes through.
--   2. `refunds.amount > 0` aborted the whole cancel of a 0.000 paid sale (a
--      comp): the order stayed `delivered`, stock consumed, every retry failed.
--   3. The day report EXCLUDED a refunded sale from its bucket AND added the
--      refund, so a 5.000 cash sale refunded the same day read «cash 0,
--      refunded 5» against a drawer that held exactly 0. Buckets are gross now
--      and the refund is subtracted per method; `net_collected` is the number
--      that must match the drawer.
--
-- Also: a future business day is refused (it froze a zero row forever) and the
-- closure insert is atomic (two concurrent closes used to 500 on 23505).
-- ============================================================================

-- ============================================================================
-- The money rule lives in the table, not in the route
-- ============================================================================
-- `cancel_order_with_reason` and `advance_order_status` are callable straight from
-- PostgREST (both are EXECUTE-granted to `authenticated`) and neither looks at
-- `paid_at`. A PAID sale cancelled through them left cash/benefitpay/net with no
-- refunds row: proven live — the order turned `cancelled`, kept `paid_at`, wrote
-- 0 refund rows, and the day report dropped 4.500 from every bucket.
--
-- The guard belongs on the row, where every path meets it.
create or replace function public.orders_cancel_guard()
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
      if (old.created_at at time zone 'Asia/Bahrain')::date
         <> (now() at time zone 'Asia/Bahrain')::date then
        raise exception 'VOID_NOT_TODAY' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$function$;

-- A trigger function needs no EXECUTE grant, and CREATE FUNCTION grants it to
-- PUBLIC by default: phase12 asserts that only the documented pre-auth read
-- carries a PUBLIC entry, and this one is not it.
revoke all on function public.orders_cancel_guard() from public, anon, authenticated;

drop trigger if exists orders_cancel_guard on public.orders;
create trigger orders_cancel_guard
  before update on public.orders
  for each row execute function public.orders_cancel_guard();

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
  if not public.has_project_role_for(v_caller, v_project, array['owner', 'manager']::text[]) then
    raise exception 'REFUND_REQUIRES_MANAGER' using errcode = '42501';
  end if;
  if char_length(v_reason) < 1 or char_length(v_reason) > 300 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  if exists (select 1 from public.refunds r where r.order_id = p_order_id) then
    raise exception 'ALREADY_REFUNDED' using errcode = '22023';
  end if;

  -- Money actually moved back only when something was collected AND it was not a
  -- comp. A 0.000 paid sale used to abort the whole cancel on `amount > 0`, so the
  -- order stayed `delivered` with its stock already consumed and every retry
  -- failed the same way.
  if v_paid_at is not null and coalesce(v_total, 0) > 0 then
    if p_refund_method is null or p_refund_method not in ('cash', 'benefitpay', 'other') then
      raise exception 'REFUND_METHOD_REQUIRED' using errcode = '22023';
    end if;
    -- Written BEFORE the transition: orders_cancel_guard refuses a paid cancel
    -- that has no ledger row in the same transaction.
    insert into public.refunds (project_id, order_id, amount, method, reason, actor_user_id)
    values (v_project, p_order_id, v_total, p_refund_method, v_reason, v_caller)
    returning id into v_refund_id;
  end if;

  perform public.advance_order_status(p_order_id, p_expected_status, 'cancelled', v_caller);

  update public.orders
     set cancel_reason = v_reason,
         cancelled_at = now(),
         cancelled_by = v_caller
   where id = p_order_id;

  if v_refund_id is null then
    return jsonb_build_object('cancelled', true, 'refunded', false);
  end if;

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

-- A repeat close returns the STORED row (already_closed), so the new figures have to
-- be stored too or they come back empty on the second read.
alter table public.day_closures
  add column if not exists refunded_cash_total numeric(14,3) not null default 0,
  add column if not exists refunded_benefitpay_total numeric(14,3) not null default 0,
  add column if not exists net_collected numeric(14,3);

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
  -- A future day can be closed by mistake from SQL, and day_closures is unique per
  -- day: the zero row then answers already_closed forever. The HTTP route refused
  -- it; the function — the boundary the migration claims — did not.
  if v_business_day > (now() at time zone 'Asia/Bahrain')::date then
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
  if v_business_day = (now() at time zone 'Asia/Bahrain')::date then
    update public.table_sessions
       set closed_at = now(),
           closed_by = v_caller
     where project_id = p_project_id
       and closed_at is null;
    get diagnostics v_closed = row_count;
  end if;

  -- ON CONFLICT, not check-then-insert: two simultaneous closes both passed the
  -- lookup above and the loser raised a raw 23505 (a 500 to the merchant).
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

revoke all on function public.close_business_day(uuid, uuid, date) from public, anon;
grant execute on function public.close_business_day(uuid, uuid, date) to authenticated, service_role;
