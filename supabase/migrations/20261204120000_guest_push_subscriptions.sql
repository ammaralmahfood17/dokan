-- ============================================================================
-- Guest push subscriptions — «خلّنا نناديك» (customer pager)
-- 2026-12-04
-- ============================================================================
-- WHY. push_subscriptions is staff-only by construction: user_id is NOT NULL and
-- its RLS policies are written for project members. A customer has no account.
-- The only thing that PROVES a subscription belongs to a real order is the order
-- row itself, so the key is order_id — never a client-supplied guest id.
-- (An earlier draft of this feature keyed on the device uuid from localStorage,
-- which silently failed whenever the customer opened the status link on another
-- device, and let anyone fill the table with rows attached to nothing.)
--
-- The row is a delivery address, never a claim on data: nothing reads an order
-- through it. Sending is service-role only and additionally requires the order's
-- status to be 'ready'.
--
-- Expiry + hourly purge: a customer who never comes back must not leave a
-- permanent row. The purge is a pg_cron job (the repository's idiom), NOT an
-- unauthenticated DELETE on a public path.
-- ============================================================================

create table if not exists public.guest_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '12 hours',
  -- One row per browser endpoint: re-subscribing re-binds that endpoint to the
  -- newest order instead of accumulating dead rows (same rule as the staff table).
  constraint guest_push_endpoint_key unique (endpoint),
  -- The same bounds the subscribe route enforces, so a bad row cannot exist even
  -- if a future caller forgets them.
  constraint guest_push_keys_len
    check (char_length(p256dh) <= 200 and char_length(auth) <= 100)
);

-- The send path: every live subscription of one order.
create index if not exists guest_push_order
  on public.guest_push_subscriptions (order_id);

-- The purge path.
create index if not exists guest_push_expiry
  on public.guest_push_subscriptions (expires_at);

alter table public.guest_push_subscriptions enable row level security;
-- NO policies on purpose: anon and authenticated read zero rows and write none.
-- The routes that touch it use createAdminClient() and are listed in
-- scripts/check-public-write-gates.mjs. Adding a "permissive policy to make the
-- subscribe page work" would turn a delivery address into a public table.

-- Hourly purge at :17 — offset from the :07 session sweep so the two never queue
-- behind each other on a small instance. Same shape as
-- 20261023120000_table_sessions.sql: unschedule-then-schedule keeps the migration
-- replayable instead of stacking a second job.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'guest-push-purge') THEN
    PERFORM cron.unschedule('guest-push-purge');
  END IF;
  PERFORM cron.schedule(
    'guest-push-purge',
    '17 * * * *',
    $cron$delete from public.guest_push_subscriptions where expires_at < now()$cron$
  );
END $$;
