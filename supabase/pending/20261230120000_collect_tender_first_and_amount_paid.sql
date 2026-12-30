-- 20261230120000_collect_tender_first_and_amount_paid.sql
--
-- F2 + F3 (2026-12-30) — the two money-writing paths that flip `paid_at`.
--
-- F2 «المدفوع = 0»: collect_table_session set paid_at + payment_method but never
--    amount_paid. 781 of 1095 issued invoices read amount_paid 0 for a settled
--    order, and the receipt hid its «المدفوع» line (it renders only when > 0).
--
-- F3 «طريقة الدفع مفقودة»: orders_issue_invoice_trg fires AFTER UPDATE OF paid_at
--    (old null -> new not null) and snapshots order_payments into the invoice.
--    Both functions wrote the UPDATE first and the ledger row afterwards, so the
--    snapshot read an empty ledger: 1095/1095 invoices carry payment_methods NULL
--    even where order_payments has the row (e.g. 20261229-00164).
--
-- The fix is ordering, not a new document: the tender row is inserted BEFORE the
-- UPDATE that flips paid_at, and the same UPDATE now fills amount_paid the way
-- mark_order_paid already did ("when amount_paid = 0 then total_amount").
-- Nothing about what is collected, or how much, changes here.
--
-- Bodies are taken from the LIVE functions (pg_get_functiondef, 2026-12-30),
-- signatures unchanged, so the existing ACLs are preserved; the revoke/grant is
-- re-issued as insurance.

-- ---------------------------------------------------------------------------
-- 1. collect_table_session — tender row first, amount_paid kept
-- ---------------------------------------------------------------------------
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

  return jsonb_build_object('marked', v_count, 'amount', v_amount, 'payment_method', v_method);
end $function$;

revoke all on function public.collect_table_session(uuid, text) from public, anon;
grant execute on function public.collect_table_session(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. mark_order_paid — the same reorder on the single-order path
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_order_paid(p_order_id uuid, p_payment_method text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_order public.orders;
  v_method text := nullif(btrim(coalesce(p_payment_method, '')), '');
  v_rows int := 0;
  v_is_server boolean := coalesce(auth.role(), '') = 'service_role';
begin
  if v_method is not null and v_method not in ('cash', 'benefitpay') then
    raise exception 'INVALID_PAYMENT_METHOD' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if not v_is_server and not public.is_project_member(v_order.project_id) then
    raise exception 'NOT_AUTHORIZED' using errcode = 'insufficient_privilege';
  end if;
  if v_order.service_type is not null then
    raise exception 'NOT_A_CONSUMPTION_ORDER' using errcode = 'check_violation';
  end if;
  if v_order.status = 'cancelled' then
    raise exception 'ORDER_CANCELLED' using errcode = 'check_violation';
  end if;

  if v_order.paid_at is not null then
    -- Already collected: keep the original fact, but fill a missing method if
    -- the caller now knows it (a null method is why the report had a hole).
    if v_order.payment_method is null and v_method is not null then
      update public.orders
         set payment_method = v_method,
             amount_paid = case when amount_paid = 0 then total_amount else amount_paid end
       where id = p_order_id
      returning payment_method, amount_paid into v_order.payment_method, v_order.amount_paid;
    end if;

    -- Repair: a sale collected before this migration, or by a write that failed
    -- between the flip and the ledger, gets its tender row now.
    insert into public.order_payments (project_id, order_id, method, amount, created_by)
    select v_order.project_id, p_order_id,
           coalesce(v_order.payment_method, v_method, 'other'),
           v_order.total_amount, auth.uid()
     where v_order.total_amount > 0
       and not exists (
         select 1 from public.order_payments
          where order_id = p_order_id and not is_change
       );
    get diagnostics v_rows = row_count;

    return jsonb_build_object('id', v_order.id, 'paid_at', v_order.paid_at,
                              'amount', v_order.total_amount, 'already_paid', true,
                              'payment_method', v_order.payment_method,
                              'ledger_rows_added', v_rows);
  end if;

  -- 2026-12-30 (F3): the tender row goes in BEFORE the flip, because the flip
  -- fires orders_issue_invoice_trg and the invoice snapshots order_payments.
  insert into public.order_payments (project_id, order_id, method, amount, created_by)
  select v_order.project_id, p_order_id,
         coalesce(v_order.payment_method, v_method, 'other'),
         v_order.total_amount, auth.uid()
   where v_order.total_amount > 0
     and not exists (
       select 1 from public.order_payments
        where order_id = p_order_id and not is_change
     );
  get diagnostics v_rows = row_count;

  update public.orders
     set paid_at = now(),
         payment_method = coalesce(v_method, payment_method),
         -- Only when nothing was recorded yet: a future split-tender flow must not
         -- have its partial amount overwritten by the settle call.
         amount_paid = case when amount_paid = 0 then total_amount else amount_paid end
   where id = p_order_id
     and paid_at is null
  returning paid_at, payment_method into v_order.paid_at, v_order.payment_method;

  insert into public.order_audit_logs (order_id, project_id, event, actor_user_id, metadata)
  values (p_order_id, v_order.project_id, 'payment_collected', auth.uid(),
          jsonb_build_object('amount', v_order.total_amount, 'scope', 'order',
                             'session_id', v_order.session_id,
                             'payment_method', v_order.payment_method,
                             'ledger_rows_added', v_rows));

  return jsonb_build_object('id', v_order.id, 'paid_at', v_order.paid_at,
                            'amount', v_order.total_amount, 'already_paid', false,
                            'payment_method', v_order.payment_method,
                            'ledger_rows_added', v_rows);
end $function$;

revoke all on function public.mark_order_paid(uuid, text) from public, anon;
grant execute on function public.mark_order_paid(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Backfill — the orders both paths settled with amount_paid = 0.
--    Total is untouched (orders_protect_amounts only guards total_amount), and
--    the invoice trigger is on UPDATE OF paid_at, so no invoice is re-issued
--    here: an issued document stays frozen.
-- ---------------------------------------------------------------------------
update public.orders
   set amount_paid = total_amount
 where paid_at is not null
   and amount_paid = 0
   and total_amount > 0;
