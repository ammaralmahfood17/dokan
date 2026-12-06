-- ============================================================================
-- WhatsApp destinations for owner alerts
-- 2026-12-06
-- ============================================================================
-- One row per project: the owner's own phone, the only recipient of the three
-- owner alerts (new order, bill request, waiter call) delivered from
-- `notifications`. Nothing here is customer-facing and nothing is broadcast.
--
-- The sending number is Dokan's, not the tenant's: at five carts a single paired
-- number covers every tenant, and at the first paying tenant the transport is
-- swapped for Meta's Cloud API — this table survives that swap unchanged, because
-- a Cloud API message is also addressed by phone number.
--
-- Additive only: one new table, no existing object is altered.
-- ============================================================================

create table if not exists public.whatsapp_links (
    id uuid default gen_random_uuid() not null,
    project_id uuid not null,
    -- Digits only, international format, without '+' — `<phone>@c.us` on the
    -- gateway, the same digits on Cloud API.
    phone text not null,
    user_id uuid,
    created_at timestamp with time zone default now() not null,
    updated_at timestamp with time zone default now() not null,
    last_delivery_at timestamp with time zone,
    last_error text,
    constraint whatsapp_links_pkey primary key (id),
    constraint whatsapp_links_project_id_fkey foreign key (project_id)
        references public.projects (id) on delete cascade,
    constraint whatsapp_links_user_id_fkey foreign key (user_id)
        references auth.users (id) on delete set null,
    constraint whatsapp_links_phone_check check (phone ~ '^[0-9]{8,15}$')
);

create unique index if not exists whatsapp_links_project_phone_uniq
    on public.whatsapp_links (project_id, phone);

create index if not exists idx_whatsapp_links_project
    on public.whatsapp_links (project_id);

create trigger whatsapp_links_updated_at
    before update on public.whatsapp_links
    for each row execute function public.update_updated_at();

alter table public.whatsapp_links enable row level security;

drop policy if exists whatsapp_links_select on public.whatsapp_links;
create policy whatsapp_links_select on public.whatsapp_links
    for select using (public.is_project_member(project_id));

drop policy if exists whatsapp_links_insert on public.whatsapp_links;
create policy whatsapp_links_insert on public.whatsapp_links
    for insert with check (public.is_project_member(project_id));

drop policy if exists whatsapp_links_update on public.whatsapp_links;
create policy whatsapp_links_update on public.whatsapp_links
    for update using (public.is_project_member(project_id))
    with check (public.is_project_member(project_id));

drop policy if exists whatsapp_links_delete on public.whatsapp_links;
create policy whatsapp_links_delete on public.whatsapp_links
    for delete using (public.is_project_member(project_id));

-- Nothing on the public menu path needs a phone number.
revoke all on table public.whatsapp_links from anon;
grant select, insert, update, delete on table public.whatsapp_links to authenticated;
grant all on table public.whatsapp_links to service_role;

comment on table public.whatsapp_links is
    'Owner WhatsApp destinations for order / bill / waiter alerts, delivered from public.notifications.';
