-- ============================================================================
-- The Z-report explains refunds, and the day follows the money
-- 2026-12-05
-- ============================================================================
-- Two accounting defects, both found by an audit pass after the day-close work.
--
-- 1. VOIDING A PAID SALE ERASED THE MONEY. A cancelled order is excluded from
--    every money bucket by design (20261205180000), but a POS sale is created
--    already paid (pos/order writes paid_at), and advance_order_status still
--    allows delivered -> cancelled for owner/manager. One tap removed the sale
--    from cash, benefitpay, unspecified AND net, while the cash stayed in the
--    drawer — nothing in the schema records a refund, so the report and the till
--    could not be reconciled. Cancelling an already-paid order of ANY status had
--    the same effect. Refunds are now their own bucket and count, so
--    cash + benefitpay + unspecified + unpaid + refunded = gross, and net stays
--    what the shop keeps.
--
-- 2. THE WINDOW FOLLOWED created_at, the MONEY follows paid_at. An order created
--    23:50 and collected at 00:20 had a created_at in yesterday's window, so
--    yesterday's closure called it unpaid and today's window did not contain it:
--    the cash sat in no day at all. The window is now coalesce(paid_at,
--    created_at) — the day the money moved, or the day the order was placed when
--    nothing has been collected yet.
--
-- Also fixes the recipe restore on cancel: it summed only 'consume' rows and
-- ignored the 'adjustment' rows an order edit writes, so an edit-then-cancel
-- credited the ORIGINAL quantity and inflated the shelf (and the opposite edit
-- left it permanently short). Restore is now the net of consume + adjustment.
--
-- Column additions are additive with defaults, so an existing closure reads 0/0
-- for refunds — the historical rows are not rewritten (they are immutable).
-- ============================================================================

alter table public.day_closures
  add column if not exists refunded_total numeric(14,3) not null default 0,
  add column if not exists refunded_count integer not null default 0;

comment on column public.day_closures.refunded_total is
  'Money collected for orders cancelled after payment (a refund). Reported as its own bucket so cash + refunds reconciles with the till.';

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
         coalesce(sum(total_amount) filter (where status = 'cancelled' and paid_at is not null), 0),
         count(*) filter (where status = 'cancelled' and paid_at is not null)::int,
         coalesce(sum(total_amount) filter (where status <> 'cancelled' and paid_at is null), 0),
         coalesce(sum(total_amount) filter (where status <> 'cancelled'), 0)
    into v_cash, v_benefitpay, v_unspecified, v_cancelled, v_refunded, v_refunded_count, v_unpaid, v_net
    from public.orders
   where project_id = p_project_id
     and service_type is null
     and coalesce(paid_at, created_at) >= v_day_start
     and coalesce(paid_at, created_at) < v_day_end;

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

CREATE OR REPLACE FUNCTION public.advance_order_status(p_order_id uuid, p_expected_status text, p_new_status text, p_caller_user_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_project_id uuid;
  v_current_status public.order_status;
  v_caller uuid;
  v_event text;
  v_rec record;
  v_qty integer;
  v_after numeric(14,3);
BEGIN
  SELECT project_id, status
    INTO v_project_id, v_current_status
    FROM public.orders
   WHERE id = p_order_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order not found' USING ERRCODE = 'P0002';
  END IF;

  v_caller := auth.uid();
  IF v_caller IS NULL AND auth.role() = 'service_role' THEN
    v_caller := p_caller_user_id;
  END IF;
  IF v_caller IS NULL OR NOT public.is_project_member_for(v_caller, v_project_id) THEN
    RAISE EXCEPTION 'not authorized for this project' USING ERRCODE = '42501';
  END IF;
  IF v_current_status::text <> p_expected_status THEN
    RAISE EXCEPTION 'STALE_STATUS: order state changed on another device'
      USING ERRCODE = 'P0001';
  END IF;
  IF NOT (
    (v_current_status = 'pending' AND p_new_status IN ('preparing', 'cancelled'))
    OR (v_current_status = 'preparing' AND p_new_status IN ('ready', 'cancelled'))
    OR (v_current_status = 'ready' AND p_new_status IN ('delivered', 'cancelled'))
    -- 2026-12-05: the cashier-mistake edge. Guarded immediately below.
    OR (v_current_status = 'delivered' AND p_new_status = 'cancelled')
  ) THEN
    RAISE EXCEPTION 'INVALID_TRANSITION: % -> %', v_current_status, p_new_status
      USING ERRCODE = '22023';
  END IF;

  -- A delivered sale has been handed to the customer and is usually already
  -- paid (POS marks it paid at creation), so voiding one is a MONEY correction:
  -- owner/manager only. It is still recorded in order_audit_logs like any other
  -- cancellation, and a cancelled order is excluded from every Z-report bucket.
  IF v_current_status = 'delivered' AND p_new_status = 'cancelled' THEN
    IF NOT public.has_project_role_for(v_caller, v_project_id, ARRAY['owner', 'manager']::text[]) THEN
      RAISE EXCEPTION 'VOID_REQUIRES_MANAGER' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.orders
     SET status = p_new_status::public.order_status
   WHERE id = p_order_id;

  IF p_new_status IN ('preparing', 'ready') THEN
    UPDATE public.order_items
       SET status = p_new_status
     WHERE order_id = p_order_id;
  END IF;

  IF p_new_status = 'cancelled' THEN
    -- Restore the original portion-based stock, if the merchant uses it.
    FOR v_rec IN
      SELECT oi.product_id, sum(oi.quantity)::integer AS quantity
        FROM public.order_items oi
       WHERE oi.order_id = p_order_id
         AND oi.product_id IS NOT NULL
         AND oi.portion_stock_deducted
       GROUP BY oi.product_id
       ORDER BY oi.product_id
    LOOP
      UPDATE public.products
         SET stock = stock + v_rec.quantity
       WHERE id = v_rec.product_id AND stock IS NOT NULL;
    END LOOP;

    -- Recipe quantities are taken from the immutable consume movements, not
    -- the current recipe, so editing a recipe after an order cannot over-credit.
    -- NET of every consumption movement, not just the original 'consume' rows:
    -- an order edited from 2 to 1 has consume -0.400 + adjustment +0.200, so
    -- restoring from 'consume' alone credited 0.400 back for 0.200 consumed and
    -- inflated the shelf on every edit-then-cancel (and the reverse edit left it
    -- permanently short). HAVING > 0 skips ingredients whose net is already zero.
    FOR v_rec IN
      SELECT ingredient_id, sum(-quantity_delta) AS quantity, unit
        FROM public.inventory_movements
       WHERE order_id = p_order_id AND movement_type IN ('consume', 'adjustment')
       GROUP BY ingredient_id, unit
      HAVING sum(-quantity_delta) > 0
       ORDER BY ingredient_id
    LOOP
      UPDATE public.ingredients
         SET quantity_on_hand = quantity_on_hand + v_rec.quantity
       WHERE id = v_rec.ingredient_id
       RETURNING quantity_on_hand INTO v_after;

      INSERT INTO public.inventory_movements (
        project_id, ingredient_id, order_id, movement_type,
        quantity_delta, stock_after, unit, actor_user_id
      ) VALUES (
        v_project_id, v_rec.ingredient_id, p_order_id, 'restore',
        v_rec.quantity, v_after, v_rec.unit, v_caller
      );
    END LOOP;
  END IF;

  v_event := CASE WHEN p_new_status = 'cancelled' THEN 'cancelled' ELSE 'status_changed' END;
  INSERT INTO public.order_audit_logs (
    order_id, project_id, event, old_status, new_status, actor_user_id, metadata
  ) VALUES (
    p_order_id, v_project_id, v_event, v_current_status::text, p_new_status,
    v_caller, jsonb_build_object('source', 'advance_order_status')
  );

  RETURN jsonb_build_object(
    'id', p_order_id,
    'old_status', v_current_status,
    'status', p_new_status
  );
END
$function$;

revoke all on function public.advance_order_status(uuid, text, text, uuid) from public, anon;
grant execute on function public.advance_order_status(uuid, text, text, uuid) to authenticated, service_role;
