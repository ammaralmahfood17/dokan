-- ============================================================================
-- Z-report: net_collected subtracts EVERY refund method
-- 2026-12-08
-- ============================================================================
-- `refunds.method` accepts 'cash' | 'benefitpay' | 'other', and
-- `cancel_and_refund_order` writes whatever the caller passes. The day report
-- subtracted only `refunded_cash_total` + `refunded_benefitpay_total`, so an
-- 'other' refund (bank transfer / a method added later) reduced NEITHER bucket
-- and VANISHED from `net_collected` while still appearing in `refunded_total`.
--
-- The identity a Z-report has to satisfy is:
--   net_collected = cash + benefitpay + unspecified - refunded_total
-- which is the same number as before whenever no 'other' refund exists.
--
-- Also: a forced close of a delivered-but-unpaid table raised
-- `TABLE_HAS_OPEN_ITEMS:0` — the ACTIVE count, which is 0 in exactly the case
-- the 2026-10-29 unpaid guard was added for. The amount now travels in the
-- error (`...:<active>:<unpaid>`) so a stale drawer can tell the cashier what
-- is still on the table.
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

  -- The four buckets: paid+cash, paid+benefitpay, paid+no method, not paid.
  -- A CANCELLED PAID order stays in its method bucket (the money did move); the
  -- refund ledger below subtracts it. That gross-minus-refunds pair is what makes
  -- the drawer reconcile on the day the money actually went back.
  -- The window is keyed on WHEN THE MONEY MOVED (paid_at) and falls back to
  -- created_at for an unpaid order.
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
     refunded_cash_total, refunded_benefitpay_total, net_collected)
  values
    (p_project_id, v_caller, v_business_day, v_cash, v_benefitpay, v_unspecified,
     v_cancelled, v_unpaid, v_net, v_closed, v_refunded, v_refunded_count,
     coalesce(v_ref_cash, 0), coalesce(v_ref_benefitpay, 0),
       coalesce(v_cash, 0) + coalesce(v_benefitpay, 0) + coalesce(v_unspecified, 0)
     - coalesce(v_refunded, 0))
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
      coalesce(v_cash, 0) + coalesce(v_benefitpay, 0) + coalesce(v_unspecified, 0)
    - coalesce(v_refunded, 0),
    'refunded_count', v_refunded_count,
    'unpaid_total', v_unpaid,
    'net_total', v_net,
    'tables_closed', v_closed
  );
end $function$;

CREATE OR REPLACE FUNCTION public.close_table_session(p_session_id uuid, p_reason text DEFAULT NULL::text, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_session public.table_sessions%ROWTYPE;
  v_active integer;
  v_unpaid numeric;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
BEGIN
  SELECT * INTO v_session FROM public.table_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SESSION_NOT_FOUND' USING ERRCODE = 'no_data_found';
  END IF;
  IF NOT public.is_project_member(v_session.project_id) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_session.closed_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'id', v_session.id, 'closed_at', v_session.closed_at,
      'closed_by', v_session.closed_by, 'already_closed', true,
      'closed_automatically', v_session.closed_automatically
    );
  END IF;

  SELECT count(*) INTO v_active
    FROM public.orders
   WHERE session_id = p_session_id
     AND status IN ('pending', 'preparing', 'ready')
     AND service_type IS NULL;

  SELECT coalesce(sum(total_amount), 0) INTO v_unpaid
    FROM public.orders
   WHERE session_id = p_session_id
     AND status <> 'cancelled'
     AND paid_at IS NULL
     AND service_type IS NULL;

  IF (v_active > 0 OR v_unpaid > 0) AND NOT p_force THEN
    -- Carry BOTH numbers: a delivered-but-unpaid table has active = 0, which
    -- used to be the entire message.
    RAISE EXCEPTION 'TABLE_HAS_OPEN_ITEMS:%:%', v_active, v_unpaid USING ERRCODE = 'check_violation';
  END IF;
  IF (v_active > 0 OR v_unpaid > 0) AND v_reason IS NULL THEN
    RAISE EXCEPTION 'REASON_REQUIRED' USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.table_sessions
     SET closed_at = now(),
         closed_by = auth.uid(),
         closed_automatically = false,
         close_reason = v_reason
   WHERE id = p_session_id
   RETURNING * INTO v_session;

  RETURN jsonb_build_object(
    'id', v_session.id, 'closed_at', v_session.closed_at, 'closed_by', v_session.closed_by,
    'active_orders', v_active, 'unpaid_amount', v_unpaid,
    'already_closed', false, 'closed_automatically', false
  );
END $function$;
