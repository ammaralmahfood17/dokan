-- 20261229160000_bill_resolve_releases_table.sql
--
-- «لما الموظف يضغط تم والزبون يدفع، الطاولة ترجع متاحة — بشرط ما فيه زبون
-- ثاني على نفس الطاولة ما طلب فاتورته بعد».
--
-- What changes, and why the earlier rule was not enough:
--
--   20261229090000 released a table as soon as the last payment landed, as long
--   as a bill had been REQUESTED. That is one step too early for a shared table:
--   the guests may still be sitting, and the staff has not yet said «تم» — the
--   money is in but nobody accepted that the table is done. The owner's rule is
--   the pair: the staff resolves the request AND the table is settled.
--
-- So a session now releases itself only when ALL of these hold:
--   1. a bill was requested for the table            (bill_requested_at not null)
--   2. no bill request of that table is still OPEN   (is_resolved = true for all)
--   3. no order on the session is live               (pending/preparing/ready)
--   4. nothing on the session is unpaid              (paid_at is null → 0 rows)
--
-- Point 2 is the new one. It is also what protects the second guest: while any
-- bill request for the table is open, the table stays put, so a table where
-- somebody has not asked for (or not settled) their bill yet cannot be freed
-- under them.
--
-- Nothing about money changes: this only decides WHEN the table is released.
-- The function keeps writing the same columns as a manual close, plus
-- closed_automatically = true and an explicit reason.

create or replace function public.maybe_autoclose_settled_session(p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_session public.table_sessions%rowtype;
  v_active integer;
  v_unpaid numeric;
  v_open_bills integer;
begin
  if p_session_id is null then
    return false;
  end if;

  -- FOR UPDATE: two cashiers settling two guests at once must not both close,
  -- and a close that races a new order must see the new order.
  select * into v_session
    from public.table_sessions
   where id = p_session_id
   for update;

  if not found or v_session.closed_at is not null then
    return false;
  end if;

  -- The whole point: only a table that said «الفاتورة» is leaving.
  if v_session.bill_requested_at is null then
    return false;
  end if;

  -- NEW: the staff has to have accepted the request («تم»). An open bill request
  -- means somebody at this table is still waiting — release nothing.
  select count(*) into v_open_bills
    from public.service_requests
   where table_id = v_session.table_id
     and type = 'bill'
     and is_resolved = false;

  if v_open_bills > 0 then
    return false;
  end if;

  select count(*) into v_active
    from public.orders
   where session_id = p_session_id
     and service_type is null
     and status in ('pending', 'preparing', 'ready');

  if v_active > 0 then
    return false;
  end if;

  select coalesce(sum(total_amount), 0) into v_unpaid
    from public.orders
   where session_id = p_session_id
     and service_type is null
     and status <> 'cancelled'
     and paid_at is null;

  if v_unpaid > 0 then
    return false;
  end if;

  update public.table_sessions
     set closed_at = now(),
         closed_by = null,
         closed_automatically = true,
         close_reason = 'إغلاق تلقائي — الموظف أكّد الفاتورة والطاولة محصّلة بالكامل'
   where id = p_session_id
     and closed_at is null;

  return found;
end $$;

revoke all on function public.maybe_autoclose_settled_session(uuid) from public;
revoke all on function public.maybe_autoclose_settled_session(uuid) from anon;
revoke all on function public.maybe_autoclose_settled_session(uuid) from authenticated;

comment on function public.maybe_autoclose_settled_session(uuid) is
  'Closes a session whose bill was requested AND accepted by staff and that has no live or unpaid order. Returns true when it closed.';

-- The missing edge: the guest pays first (nothing closes, the request is still
-- open), then the staff taps «تم». That tap is the moment the table is settled.
create or replace function public.service_requests_maybe_autoclose_session()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_session_id uuid;
begin
  select s.id into v_session_id
    from public.table_sessions s
   where s.table_id = new.table_id
     and s.closed_at is null
   order by s.opened_at desc
   limit 1;

  if v_session_id is not null then
    perform public.maybe_autoclose_settled_session(v_session_id);
  end if;

  return new;
end $$;

revoke all on function public.service_requests_maybe_autoclose_session() from public;
revoke all on function public.service_requests_maybe_autoclose_session() from anon;
revoke all on function public.service_requests_maybe_autoclose_session() from authenticated;

drop trigger if exists service_requests_autoclose_settled_session on public.service_requests;
create trigger service_requests_autoclose_settled_session
  after update of is_resolved on public.service_requests
  for each row
  when (
    new.type = 'bill'
    and new.is_resolved is true
    and old.is_resolved is distinct from new.is_resolved
  )
  execute function public.service_requests_maybe_autoclose_session();
