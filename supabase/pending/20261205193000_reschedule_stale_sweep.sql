-- ============================================================================
-- The 8-hour sweep comes back (owner decision, second pass)
-- 2026-12-05
-- ============================================================================
-- Two decisions, both the owner's, both now true at once:
--
--   1. The DAY is closed by a person. Nothing closes a business day at midnight;
--      «إغلاق الكاشير» is a button and close_business_day is the only path.
--   2. An ABANDONED TABLE is still cleaned up. A session left open for more than
--      eight hours is not a shift, it is a table nobody closed — it keeps the
--      floor plan lit and the drawer's running total alive for a customer who
--      left. auto_close_stale_sessions() closes exactly those, hourly at :07.
--
-- 20261205192000 removed BOTH at once; this restores only the sweep. The
-- distinction that matters: the sweep never writes a day_closures row, never
-- touches an order, and never claims the day is over — it just frees a table.
--
-- Known effect, stated so it is not rediscovered as a bug: the rule is
-- `opened_at < now() - 8 hours`, so a shop that opens at 16:00 and keeps selling
-- past midnight will have that first session freed at 00:07 (the orders are
-- intact; a new scan opens a fresh session). If that ever bites, the fix is to
-- key the sweep on INACTIVITY (last order) rather than opened_at — a one-line
-- change in the function, not in this schedule.
-- ============================================================================

do $$
begin
  -- cron.schedule is idempotent by jobname in pg_cron >= 1.4, but guard anyway so
  -- a re-run cannot stack a second job.
  if not exists (select 1 from cron.job where jobname = 'auto-close-table-sessions') then
    perform cron.schedule(
      'auto-close-table-sessions',
      '7 * * * *',
      'SELECT public.auto_close_stale_sessions();'
    );
  end if;
end $$;

comment on function public.auto_close_stale_sessions() is
  'Hourly at :07 (20261205193000): frees a table whose session has been open more than 8 hours. Never closes a business day and never touches an order — the daily close stays a staff button.';
