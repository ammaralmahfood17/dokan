-- ============================================================================
-- Notification outbox — alerts as rows, not as side effects
-- 2026-12-06
-- ============================================================================
-- Today every alert is a fire-and-forget POST inside the request that created it
-- (Telegram in the order route, push in the service-request path). When that
-- POST fails the alert is gone, and the only trace is a Sentry breadcrumb.
--
-- This table makes an alert a durable row: the request writes it, a worker
-- claims it, a channel adapter delivers it, and the outcome is stored. That is
-- what lets the transport change (self-hosted gateway today, Meta Cloud API at
-- the first paying tenant) without touching any product code, and what makes a
-- failed alert visible instead of silent.
--
-- Wording is decided by the app and stored in `payload.text`: the worker stays a
-- dumb transport, so currency formatting and Arabic copy never fork between
-- Dokan and a delivery process.
--
-- Additive only: one new table + one function, no existing object is altered.
-- ============================================================================

create table if not exists public.notifications (
    id uuid default gen_random_uuid() not null,
    project_id uuid not null,
    -- order | bill | waiter | test — the three owner alerts plus the settings ping
    kind text not null,
    -- {"text": "…"} today; the shape is the channel's business, not the schema's
    payload jsonb not null default '{}'::jsonb,
    channels text[] not null default array['whatsapp']::text[],
    status text not null default 'pending',
    attempts integer not null default 0,
    -- A claimed row is invisible until its lease expires: a worker that dies
    -- mid-send does not take the alert with it.
    next_attempt_at timestamp with time zone not null default now(),
    sent_at timestamp with time zone,
    last_error text,
    -- Idempotency for a retried request: `order:<uuid>` / `bill:<uuid>`.
    dedupe_key text,
    created_at timestamp with time zone not null default now(),
    constraint notifications_pkey primary key (id),
    constraint notifications_project_id_fkey foreign key (project_id)
        references public.projects (id) on delete cascade,
    constraint notifications_kind_check check (kind in ('order', 'bill', 'waiter', 'test')),
    constraint notifications_status_check check (status in ('pending', 'sent', 'failed', 'skipped'))
);

-- The claim query's index: only pending rows are ever scanned.
create index if not exists idx_notifications_due
    on public.notifications (next_attempt_at)
    where status = 'pending';

create index if not exists idx_notifications_project
    on public.notifications (project_id, created_at desc);

create unique index if not exists notifications_project_dedupe_uniq
    on public.notifications (project_id, dedupe_key)
    where dedupe_key is not null;

alter table public.notifications enable row level security;

drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications
    for select using (public.is_project_member(project_id));

revoke all on table public.notifications from anon;
grant select on table public.notifications to authenticated;
grant all on table public.notifications to service_role;

-- ----------------------------------------------------------------------------
-- Claim: hand N due rows to one caller, each on a 2-minute lease.
-- SECURITY DEFINER so the worker (service_role, no direct UPDATE grant needed)
-- can claim atomically with FOR UPDATE SKIP LOCKED — two workers never take the
-- same alert, and neither blocks the other.
-- ----------------------------------------------------------------------------
create or replace function public.claim_notifications(p_limit integer default 20)
returns setof public.notifications
language plpgsql
security definer
set search_path = public
as $$
begin
    return query
    update public.notifications n
       set attempts = n.attempts + 1,
           next_attempt_at = now() + interval '2 minutes'
     where n.id in (
             select c.id
               from public.notifications c
              where c.status = 'pending'
                and c.next_attempt_at <= now()
              order by c.next_attempt_at
              limit greatest(1, least(p_limit, 100))
              for update skip locked
           )
    returning n.*;
end;
$$;

revoke execute on function public.claim_notifications(integer) from public, anon, authenticated;
grant execute on function public.claim_notifications(integer) to service_role;

comment on table public.notifications is
    'Outbox for owner alerts (order / bill / waiter / test). Written by Dokan, claimed and delivered by the notifier worker.';
