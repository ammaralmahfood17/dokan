-- 20261230120100_autoclose_open_bills_scoped_to_session.sql
--
-- F4 (2026-12-30) — one more bound on the auto-release rule.
--
-- `maybe_autoclose_settled_session` counts the OPEN bill requests of the table:
-- «no bill request of that table is still open» was implemented as
-- `table_id = v_session.table_id and type = 'bill' and is_resolved = false` —
-- with no time bound. A request left unresolved by an EARLIER sitting (the staff
-- closed that table by hand without tapping «تم») therefore made every later
-- sitting on the same table unable to auto-release: the count stayed > 0
-- forever and the new guest's table never freed itself.
--
-- The request is a fact of the sitting it was asked in, so it now counts only
-- when `created_at >= v_session.opened_at`. Nothing else changes: the same
-- pair rule (staff resolved AND nothing live AND nothing unpaid), the same
-- writes, the same grants. Body copied from the LIVE function (2026-12-30).

CREATE OR REPLACE FUNCTION public.maybe_autoclose_settled_session(p_session_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
     and is_resolved = false
     -- 2026-12-30 (F4): a request belongs to the sitting that was open when it was
     -- asked. Without this bound a bill request left open by an earlier sitting
     -- (the staff closed the table without tapping «تم») blocked every later
     -- sitting on the same table from auto-releasing, forever.
     and created_at >= v_session.opened_at;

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
end $function$;

revoke all on function public.maybe_autoclose_settled_session(uuid) from public, anon, authenticated;
grant execute on function public.maybe_autoclose_settled_session(uuid) to service_role;
