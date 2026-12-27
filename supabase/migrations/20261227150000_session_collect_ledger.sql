-- ============================================================================
-- Collecting a table session writes the same ledger row paying one order does
-- 2026-12-27 (audit bug-audit-2026-12-27.md §3)
-- ============================================================================
-- `collect_table_session` flipped `paid_at` on every unpaid order of the session and
-- wrote an audit log, but no `order_payments` row. The Z-report reads the ledger, so a
-- session collected from the tables screen contributed nothing to the takings while the
-- orders were marked paid — and a later `settle_order_payments` (which only refuses when
-- ledger rows already exist) then added the full amount, double-counting the sale in
-- every report that sums both facts.
--
-- The fix is the one `mark_order_paid` already uses: the tender row is a side effect of the
-- collect, written with the same method resolution (`recorded → requested → 'other'`).
-- `settle_order_payments`' own replay guard then sees the row and refuses the second
-- settlement, which is what closes the double count.
--
-- Idempotency: the insert is skipped when the order already has a non-change ledger row, so
-- re-running a collect (or a session collected before this migration) never duplicates.
-- ============================================================================

create or replace function public.collect_table_session(
  p_session_id uuid,
  p_payment_method text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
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

  select project_id into v_project from public.table_sessions where id = p_session_id;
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
end $$;

revoke all on function public.collect_table_session(uuid, text) from public, anon;
grant execute on function public.collect_table_session(uuid, text) to authenticated, service_role;
