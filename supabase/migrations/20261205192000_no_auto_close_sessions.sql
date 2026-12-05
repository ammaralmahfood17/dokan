-- ============================================================================
-- Stop closing table sessions automatically — the staff closes the day
-- 2026-12-05
-- ============================================================================
-- Owner decision: a shop that is still selling at half past midnight must not
-- have its tables freed underneath it.
--
-- What was running: `auto-close-table-sessions`, hourly at :07, which closed
-- every session older than EIGHT HOURS with close_reason «إغلاق آلي» and
-- closed_automatically = true. For an evening trade that opens around 16:00 this
-- fires just past midnight — which is why it read as "the system closes my day at
-- 12". The orders were untouched, but the board emptied: the table showed as
-- free, the drawer's running total vanished, and the customer's status page lost
-- its session while the kitchen was still working.
--
-- Now: NOTHING closes a session except a person. The POS «إغلاق الكاشير» button
-- (close_business_day) closes the open sessions of the day it closes, and the
-- drawer can close one table early. The function is kept — dropping it would make
-- a rollback impossible and its body documents the old behaviour — but it is no
-- longer scheduled.
--
-- Trade-off, stated plainly: a session nobody closes stays open (and keeps its
-- table occupied) until staff closes it. That is the point of the change; the
-- dashboard's floor plan is what shows the debt.
-- ============================================================================

do $$
declare
  v_job bigint;
begin
  select jobid into v_job
    from cron.job
   where jobname = 'auto-close-table-sessions';

  if v_job is not null then
    perform cron.unschedule(v_job);
  end if;
end $$;

comment on function public.auto_close_stale_sessions() is
  'NOT SCHEDULED since 20261205192000 (owner decision): a person closes the day, the system does not. Kept for rollback; see that migration.';
