-- Collecting a table session takes a row lock.
-- ============================================================================
-- The session row was read unlocked, so two collects racing (double tap, or a collect meeting a
-- close) both saw the same unpaid orders and each wrote a tender row for them: the ledger counted
-- the table twice. FOR UPDATE serialises the callers; the second finds nothing left.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.collect_table_session(p_session_id uuid, p_payment_method text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

  -- Audit 2026-12-27: the session row was read without a lock, so two collects (a double tap on
  -- the tables screen, or a collect racing a close) both saw the same unpaid orders and both
  -- wrote a tender row per order. FOR UPDATE serialises them: the second caller re-reads and
  -- finds nothing left to collect.
  select project_id into v_project from public.table_sessions where id = p_session_id for update;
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
    returning id, total_amount, payment_method, project_id, amount_paid
  loop
    v_count := v_count + 1;
    v_amount := v_amount + coalesce(r.total_amount, 0);

    -- The ledger is what the Z-report sums. Without this row the session's takings were
    -- invisible at collect time and appeared later as a second settlement (audit §3).
    insert into public.order_payments (project_id, order_id, method, amount, created_by)
    select r.project_id, r.id, coalesce(r.payment_method, v_method, 'other'), r.total_amount, auth.uid()
     where not exists (
       select 1 from public.order_payments p
        where p.order_id = r.id and not p.is_change
     );

    insert into public.order_audit_logs (order_id, project_id, event, actor_user_id, metadata)
    values (r.id, v_project, 'payment_collected', auth.uid(),
            jsonb_build_object('amount', r.total_amount, 'session_id', p_session_id,
                               'payment_method', r.payment_method, 'scope', 'session'));
  end loop;

  return jsonb_build_object('marked', v_count, 'amount', v_amount, 'payment_method', v_method);
end $function$;

revoke all on function public.collect_table_session(uuid, text) from public, anon;
grant execute on function public.collect_table_session(uuid, text) to authenticated, service_role;
