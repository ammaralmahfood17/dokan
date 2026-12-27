-- ============================================================================
-- A refund returns what was collected, not what was ordered
-- 2026-12-27 (audit 2026-12-27, medium batch)
-- ============================================================================
-- `cancel_and_refund_order` wrote the refund row for `orders.total_amount`. With split tender
-- or a partial payment the shop had taken less than that, so cancelling refunded money it never
-- received and the Z-report disagreed with the till by exactly the unpaid remainder.
--
-- The amount now comes from the payment ledger (change rows excluded), falling back to the order
-- total only when the ledger has nothing — a sale recorded before the ledger existed.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.cancel_and_refund_order(p_order_id uuid, p_expected_status text, p_reason text, p_refund_method text, p_caller_user_id uuid DEFAULT NULL::uuid)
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
  v_collected numeric(14,3);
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
  -- Audit 2026-12-27: the refund was written for the order's TOTAL, so an order that was only
  -- partly paid refunded money the shop never collected. The ledger is the record of what
  -- actually came in (change rows excluded), with the order total only as a fallback for a sale
  -- recorded before the ledger existed.
  select coalesce(sum(op.amount) filter (where not op.is_change), 0)
    into v_collected
    from public.order_payments op
   where op.order_id = p_order_id;
  if coalesce(v_collected, 0) <= 0 then
    v_collected := coalesce(v_total, 0);
  end if;

  if v_paid_at is not null and coalesce(v_collected, 0) > 0 then
    if p_refund_method is null or p_refund_method not in ('cash', 'benefitpay', 'other') then
      raise exception 'REFUND_METHOD_REQUIRED' using errcode = '22023';
    end if;
    -- Written BEFORE the transition: orders_cancel_guard refuses a paid cancel
    -- that has no ledger row in the same transaction.
    insert into public.refunds (project_id, order_id, amount, method, reason, actor_user_id)
    values (v_project, p_order_id, v_collected, p_refund_method, v_reason, v_caller)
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
