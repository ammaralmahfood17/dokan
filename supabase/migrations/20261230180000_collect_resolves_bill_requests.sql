-- 20261230180000_collect_resolves_bill_requests.sql
--
-- «تحصيل الطاولة = تم» (owner decision 2026-12-30, after the P0 fix gave a bill
-- request one action at a time): when the staff collect the table in
-- `collect_table_session`, the OPEN bill requests of that sitting are resolved in
-- the same transaction — no second tap on the kitchen board. The existing
-- service_requests trigger then runs the same pair rule (paid + resolved) and the
-- table releases itself.
--
-- Scope: requests of THIS sitting only (`created_at >= session.opened_at`); a
-- stale unresolved request from an earlier sitting is left as it is (F4's bound).
-- Nothing about money changes; the return gains `requests_resolved`.
--
-- Body copied from the LIVE function (2026-12-30, includes
-- 20261230120000's tender-first + amount_paid changes). Signature and grants
-- unchanged.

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
  v_requests integer := 0;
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

  -- 2026-12-30 (F2/F3): select the unpaid orders, write the tender row, and only
  -- then flip paid_at. The flip fires orders_issue_invoice_trg, which reads
  -- order_payments for the invoice snapshot — so the ledger row has to exist by
  -- then (F3), and amount_paid must no longer stay 0 (F2).
  for r in
    select id, total_amount, payment_method, project_id
      from public.orders
     where session_id = p_session_id
       and paid_at is null
       and status <> 'cancelled'
       and service_type is null
     for update
  loop
    -- The ledger is what the Z-report sums. Without this row the session's takings were
    -- invisible at collect time and appeared later as a second settlement (audit §3).
    insert into public.order_payments (project_id, order_id, method, amount, created_by)
    select r.project_id, r.id, coalesce(r.payment_method, v_method, 'other'), r.total_amount, auth.uid()
     where r.total_amount > 0
       and not exists (
         select 1 from public.order_payments p
          where p.order_id = r.id and not p.is_change
       );

    update public.orders
       set paid_at = now(),
           -- A method already recorded at creation (POS) wins over a null collect.
           payment_method = coalesce(v_method, payment_method),
           amount_paid = case when amount_paid = 0 then total_amount else amount_paid end
     where id = r.id
       and paid_at is null;

    v_count := v_count + 1;
    v_amount := v_amount + coalesce(r.total_amount, 0);

    insert into public.order_audit_logs (order_id, project_id, event, actor_user_id, metadata)
    values (r.id, v_project, 'payment_collected', auth.uid(),
            jsonb_build_object('amount', r.total_amount, 'session_id', p_session_id,
                               'payment_method', coalesce(r.payment_method, v_method),
                               'scope', 'session'));
  end loop;

  -- 2026-12-30 (owner flow decision): collecting the table IS the «تم» for a bill
  -- request of this sitting — no second tap on the kitchen board. Resolving it
  -- lets the existing trigger release the table (paid + resolved) and clears the
  -- board. Only requests asked while THIS session was open; an unresolved request
  -- from an earlier sitting is left untouched.
  update public.service_requests sr
     set is_resolved = true
    from public.table_sessions s
   where s.id = p_session_id
     and sr.project_id = v_project
     and sr.table_id = s.table_id
     and sr.type = 'bill'
     and sr.is_resolved = false
     and sr.created_at >= s.opened_at;
  get diagnostics v_requests = row_count;

  return jsonb_build_object('marked', v_count, 'amount', v_amount, 'payment_method', v_method,
                             'requests_resolved', v_requests);
end $function$;

revoke all on function public.collect_table_session(uuid, text) from public, anon;
grant execute on function public.collect_table_session(uuid, text) to authenticated, service_role;
