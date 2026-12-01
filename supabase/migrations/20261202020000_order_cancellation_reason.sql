-- F2 (audit 2026-11-30): cancel an order with a REQUIRED, recorded reason.
--
-- advance_order_status already does the atomic state transition + stock/recipe restore + the
-- audit row on cancel; it is left untouched. This adds the reason columns and a thin SECURITY
-- DEFINER wrapper that enforces the reason and stamps it, so cancelling from a staff account
-- must name a cause — and the customer's status screen can show it.

alter table public.orders
  add column if not exists cancel_reason text,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid;

alter table public.orders
  drop constraint if exists orders_cancel_reason_check;
alter table public.orders
  add constraint orders_cancel_reason_check
  check (cancel_reason is null or char_length(btrim(cancel_reason)) between 1 and 300);

create or replace function public.cancel_order_with_reason(
  p_order_id uuid,
  p_expected_status text,
  p_reason text,
  p_caller_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text;
  v_caller uuid;
begin
  v_reason := btrim(coalesce(p_reason, ''));
  if char_length(v_reason) < 1 or char_length(v_reason) > 300 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;

  -- The state machine + stock restore + audit event live in the existing RPC; run it in the
  -- SAME transaction so the cancel and the reason cannot be split by a failure.
  perform public.advance_order_status(p_order_id, p_expected_status, 'cancelled', p_caller_user_id);

  v_caller := coalesce(auth.uid(), p_caller_user_id);
  update public.orders
     set cancel_reason = v_reason,
         cancelled_at = now(),
         cancelled_by = v_caller
   where id = p_order_id;

  return jsonb_build_object(
    'id', p_order_id,
    'status', 'cancelled',
    'cancel_reason', v_reason
  );
end;
$$;

revoke execute on function public.cancel_order_with_reason(uuid, text, text, uuid) from public, anon;
grant execute on function public.cancel_order_with_reason(uuid, text, text, uuid) to authenticated, service_role;
