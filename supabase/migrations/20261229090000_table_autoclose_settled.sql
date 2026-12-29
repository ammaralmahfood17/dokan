-- 20261229090000_table_autoclose_settled.sql
--
-- «الطاولة ترجع متاحة لحالها» — a table that asked for its bill and is fully
-- settled stops needing a staff tap to be released.
--
-- WHY THIS IS SAFE TO AUTOMATE
--   * It only ever runs on a session that ASKED for the bill (`bill_requested_at`
--     is not null). A table that paid up front but is still sitting there keeps
--     today's behaviour: the cashier releases it (or the 8h sweep does).
--   * It refuses while any order on the table is still live (pending/preparing/
--     ready) or unpaid — the same two conditions `close_session` enforces before
--     it will close without force. Nothing new is allowed to be left behind.
--   * It writes the SAME columns the manual close writes, plus
--     `closed_automatically = true` and an explicit `close_reason`, so the
--     Z-report and the audit trail can tell an automatic release from a staff one.
--   * No existing function is rewritten to carry this logic: the release rides
--     triggers, so `mark_order_paid`, `collect_table_session` and
--     `settle_order_payments` keep their behaviour and their return shapes.
--
-- The session flag itself is unchanged (the floor plan still turns «بانتظار
-- الفاتورة» on the first bill request for the whole table).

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
         close_reason = 'إغلاق تلقائي — الطاولة محصّلة بالكامل بعد طلب الفاتورة'
   where id = p_session_id
     and closed_at is null;

  return found;
end $$;

revoke all on function public.maybe_autoclose_settled_session(uuid) from public;
revoke all on function public.maybe_autoclose_settled_session(uuid) from anon;
revoke all on function public.maybe_autoclose_settled_session(uuid) from authenticated;

comment on function public.maybe_autoclose_settled_session(uuid) is
  'Closes a table session that asked for the bill and has no live or unpaid order. Returns true when it closed.';

-- Every path that can settle the last order funnels through this trigger:
-- mark_order_paid / collect_table_session / settle_order_payments all UPDATE
-- orders.paid_at, and cancelling an unpaid order lowers the unpaid total.
create or replace function public.orders_maybe_autoclose_session()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  perform public.maybe_autoclose_settled_session(new.session_id);
  return null;
end $$;

-- Trigger functions still inherit PUBLIC EXECUTE from this database's default
-- privileges; phase12_function_grants pins that surface to one documented
-- function, so close ours here rather than making an exception.
revoke all on function public.orders_maybe_autoclose_session() from public;
revoke all on function public.orders_maybe_autoclose_session() from anon;
revoke all on function public.orders_maybe_autoclose_session() from authenticated;

drop trigger if exists orders_autoclose_settled_session on public.orders;
create trigger orders_autoclose_settled_session
  after update of paid_at, status on public.orders
  for each row
  when (
    new.session_id is not null
    and new.service_type is null
    and (new.paid_at is not null or new.status = 'cancelled')
  )
  execute function public.orders_maybe_autoclose_session();

-- The other order of events: everything is already paid, and the guest THEN taps
-- «طلب فاتورة». The table is settled and leaving, so release it in the same
-- breath instead of waiting for a staff tap.
create or replace function public.touch_bill_requested()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_session_id uuid;
begin
  if new.type = 'bill' and new.table_id is not null then
    update public.table_sessions
       set bill_requested_at = now()
     where table_id = new.table_id
       and closed_at is null
       and bill_requested_at is null;

    select s.id into v_session_id
      from public.table_sessions s
     where s.table_id = new.table_id
       and s.closed_at is null
     order by s.opened_at desc
     limit 1;

    if v_session_id is not null then
      perform public.maybe_autoclose_settled_session(v_session_id);
    end if;
  end if;
  return new;
end $$;
