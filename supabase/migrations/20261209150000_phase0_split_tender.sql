-- ============================================================================
-- Phase 0 (second half) — split tender: settle an order with N payments
-- 2026-12-09 · pending approval
-- ============================================================================
-- `mark_order_paid` settles ONE method, which covers the counter's cash-or-card
-- flow and nothing else. The normal Bahraini sale is 0.300 cash + 1.200
-- benefitpay, and a table bill can be split across three cards.
--
-- This adds one function and touches nothing else: the ledger, its RLS and
-- `mark_order_paid` stay exactly as applied in 20261209120000.
--
-- Money rules encoded here (mirrored in src/lib/tender-split.ts, which the route
-- uses to answer before the order is even created):
--   * every tender is positive, and the sum must cover total + rounding delta;
--   * change exists only when a cash tender is in the set;
--   * change can never exceed the cash actually received;
--   * the whole set is written in one transaction or none of it is.
-- The rounding itself is computed server-side by the caller (integer fils) and
-- arrives as p_rounding_delta, so the function never re-derives a policy.
-- ============================================================================

create or replace function public.settle_order_payments(
  p_order_id uuid,
  p_payments jsonb,
  p_rounding_delta numeric default 0
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_order     public.orders;
  v_is_server boolean := coalesce(auth.role(), '') = 'service_role';
  v_item      jsonb;
  v_method    text;
  v_amount    numeric;
  v_tendered  numeric;
  v_paid      numeric := 0;
  v_cash      numeric := 0;
  v_due       numeric;
  v_change    numeric;
  v_rows      int := 0;
  v_methods   text[] := '{}';
  v_paid_at   timestamptz;
begin
  if p_payments is null or jsonb_typeof(p_payments) <> 'array' or jsonb_array_length(p_payments) = 0 then
    raise exception 'NO_PAYMENTS' using errcode = '22023';
  end if;
  if p_rounding_delta is null or abs(p_rounding_delta) > 0.05 then
    raise exception 'BAD_ROUNDING_DELTA:%', p_rounding_delta using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if not v_is_server and not public.is_project_member(v_order.project_id) then
    raise exception 'NOT_AUTHORIZED' using errcode = 'insufficient_privilege';
  end if;
  if v_order.status = 'cancelled' then
    raise exception 'ORDER_CANCELLED' using errcode = 'check_violation';
  end if;

  -- Already settled: a replay (offline retry, double tap after a timeout) must not
  -- add a second set of tenders. Return the recorded facts instead.
  if exists (select 1 from public.order_payments where order_id = p_order_id and not is_change) then
    return jsonb_build_object(
      'id', v_order.id, 'paid_at', v_order.paid_at, 'already_paid', true,
      'amount_paid', v_order.amount_paid, 'change', v_order.amount_change,
      'rounding_delta', v_order.rounding_delta, 'ledger_rows_added', 0
    );
  end if;

  for v_item in select * from jsonb_array_elements(p_payments) loop
    v_method := nullif(btrim(coalesce(v_item->>'method', '')), '');
    v_amount := (v_item->>'amount')::numeric;
    v_tendered := case when v_item ? 'tendered' and v_item->>'tendered' is not null
                       then (v_item->>'tendered')::numeric else null end;

    if v_method is null or v_method not in ('cash', 'benefitpay', 'link', 'other') then
      raise exception 'BAD_METHOD:%', coalesce(v_method, '(null)') using errcode = '22023';
    end if;
    if v_amount is null or v_amount <= 0 then
      raise exception 'BAD_AMOUNT:%', coalesce(v_amount::text, '(null)') using errcode = '22023';
    end if;
    if v_tendered is not null and v_tendered < 0 then
      raise exception 'BAD_AMOUNT:%', v_tendered using errcode = '22023';
    end if;

    v_paid := v_paid + v_amount;
    if v_method = 'cash' then
      v_cash := v_cash + v_amount;
    end if;
    v_methods := array_append(v_methods, v_method);
  end loop;

  v_due := round(v_order.total_amount + p_rounding_delta, 3);
  if v_paid < v_due then
    raise exception 'SHORT_PAYMENT:%', round(v_due - v_paid, 3) using errcode = '22023';
  end if;

  v_change := round(v_paid - v_due, 3);
  if v_change > 0 and v_cash = 0 then
    raise exception 'OVERPAY_WITHOUT_CASH' using errcode = '22023';
  end if;
  if v_change > v_cash then
    raise exception 'CHANGE_EXCEEDS_CASH' using errcode = '22023';
  end if;

  insert into public.order_payments (project_id, order_id, method, amount, tendered, change, created_by)
  select v_order.project_id,
         p_order_id,
         x.method,
         x.amount,
         x.tendered,
         case when x.method = 'cash' then v_change else 0 end,
         auth.uid()
    from jsonb_to_recordset(p_payments) as x(method text, amount numeric, tendered numeric);

  get diagnostics v_rows = row_count;

  update public.orders
     set paid_at        = coalesce(paid_at, now()),
         payment_method = case when cardinality(v_methods) = 1 then v_methods[1]
                               when 'cash' = any(v_methods) then 'cash'
                               else coalesce(payment_method, 'benefitpay') end,
         amount_paid    = v_paid,
         amount_change  = v_change,
         rounding_delta = p_rounding_delta
   where id = p_order_id
  returning paid_at into v_paid_at;

  insert into public.order_audit_logs (order_id, project_id, event, actor_user_id, metadata)
  values (p_order_id, v_order.project_id, 'payment_collected', auth.uid(),
          jsonb_build_object('amount', v_paid, 'scope', 'order', 'session_id', v_order.session_id,
                             'payment_method', v_methods, 'change', v_change,
                             'rounding_delta', p_rounding_delta, 'ledger_rows_added', v_rows));

  return jsonb_build_object(
    'id', p_order_id, 'paid_at', v_paid_at, 'already_paid', false,
    'amount_paid', v_paid, 'change', v_change, 'rounding_delta', p_rounding_delta,
    'ledger_rows_added', v_rows
  );
end;
$function$;

-- Staff sessions and the server only; anon keeps no path to money.
revoke all on function public.settle_order_payments(uuid, jsonb, numeric) from public, anon;
grant execute on function public.settle_order_payments(uuid, jsonb, numeric) to authenticated, service_role;
