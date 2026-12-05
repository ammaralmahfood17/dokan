-- ============================================================================
-- guest_push_subscriptions.project_id — covering index (correction to #65)
-- 2026-12-04
-- ============================================================================
-- WHY THIS EXISTS. #65 shipped the table with an index on order_id (the send
-- path) and on expires_at (the purge), but not on project_id — and
-- supabase/tests/phase7_no_permissive.sql asserts that EVERY foreign key in
-- public has an index whose FIRST column is that key. CI caught it on the first
-- push after #65 applied, which is exactly the job that assertion exists to do.
--
-- Additive and index-only: no data change, no lock beyond a normal CREATE INDEX.
-- If the live table ever grows past a few thousand rows before the next push,
-- rebuild as CREATE INDEX CONCURRENTLY outside this transaction; today it holds
-- at most a couple of dozen rows per café.
-- ============================================================================

create index if not exists guest_push_project
  on public.guest_push_subscriptions (project_id);
