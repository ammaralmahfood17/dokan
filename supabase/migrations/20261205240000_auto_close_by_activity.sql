-- ============================================================================
-- An abandoned table is judged by its last activity, not by when it opened
-- 2026-12-05
-- ============================================================================
-- The 8-hour sweep (20261205193000) keyed on `opened_at < now() - interval
-- '8 hours'`, which closes a table that is still TRADING: a table opened at 16:00
-- by the first guest of the evening is swept at 00:07 while people are still
-- sitting at it. The owner asked for «أي جلسة أقدم من 8 ساعات تُغلق تلقائياً»,
-- and the intent is an abandoned table, not an early dinner.
--
-- Last activity = the later of the session's own opening and its newest order.
-- A table with a coffee rung 20 minutes ago is not abandoned, however long it has
-- been open; a table with nothing for 8 hours is, however recently it opened.
--
-- The day-close path (close_business_day) already closes EVERY open session of
-- the project when the staff closes the register for TODAY's business day, and
-- reports them in `tables_closed`; that behaviour is unchanged. Closing a PAST
-- day still touches no session — it is a report correction, not the end of a
-- shift.
-- ============================================================================

create or replace function public.auto_close_stale_sessions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  v_count integer;
begin
  with activity as (
    select s.id,
           greatest(
             s.opened_at,
             coalesce(max(o.created_at), s.opened_at)
           ) as last_activity
      from public.table_sessions s
      left join public.orders o
             on o.session_id = s.id
            and o.created_at is not null
     where s.closed_at is null
     group by s.id, s.opened_at
  ),
  stale as (
    update public.table_sessions t
       set closed_at = now(),
           closed_by = null,
           closed_automatically = true,
           close_reason = 'إغلاق آلي — لا نشاط على الطاولة منذ 8 ساعات'
      from activity a
     where t.id = a.id
       and a.last_activity < now() - interval '8 hours'
    returning 1
  )
  select count(*) into v_count from stale;
  return v_count;
end;
$function$;

revoke all on function public.auto_close_stale_sessions() from public, anon, authenticated;
grant execute on function public.auto_close_stale_sessions() to service_role;
