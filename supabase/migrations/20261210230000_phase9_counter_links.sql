-- ============================================================================
-- Phase 9 — the counter link: a cashier without an account (Wave 3, 2026-12-10)
-- ============================================================================
-- The competitor's best activation trick is that a branch opens a link and starts
-- stamping — no email, no password, no dashboard access. The trade is honest if the
-- capability is SMALL and REVOCABLE:
--
--   • the link can stamp a card and read that card's balance. Nothing else: no
--     prices, no orders, no customer list, no settings;
--   • the token is 96 bits of randomness, expires (30 days by default) and can be
--     revoked the moment it leaks — a revoked link is dead on the next call;
--   • every stamp it writes carries the note «رابط الكاشير» and a null actor, so
--     the owner can tell a link stamp from a logged-in one in the ledger;
--   • the link's own output is rate-limited per day, so a stolen link cannot mint a
--     thousand rewards overnight.
--
-- This is a capability URL, and the whole design is about keeping the capability
-- small enough that losing it is annoying rather than fatal.
-- ============================================================================

create table if not exists public.counter_links (
  id          uuid primary key default extensions.gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  token       text not null unique check (token ~ '^[0-9a-f]{24}$'),
  label       text check (label is null or length(btrim(label)) between 1 and 40),
  expires_at  timestamptz not null default now() + interval '30 days',
  revoked_at  timestamptz,
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);

create index if not exists counter_links_project_idx on public.counter_links (project_id, created_at desc);
create index if not exists counter_links_creator_idx on public.counter_links (created_by);

alter table public.counter_links enable row level security;

drop policy if exists counter_links_member_read on public.counter_links;
create policy counter_links_member_read on public.counter_links
  for select to authenticated
  using (public.is_project_member(project_id));

revoke all on public.counter_links from anon;
grant select on public.counter_links to authenticated;

-- ----------------------------------------------------------------------------
-- Owner: create and revoke
-- ----------------------------------------------------------------------------
create or replace function public.counter_link_create(
  p_project_id uuid,
  p_label text default null,
  p_days integer default 30,
  p_caller_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_caller uuid := coalesce(auth.uid(), case when auth.role() = 'service_role' then p_caller_user_id end);
  v_days   integer := coalesce(p_days, 30);
  v_token  text;
  v_id     uuid;
begin
  -- Owner/manager only: a cashier with a link must not be able to mint another link.
  if v_caller is null or not public.has_project_role_for(v_caller, p_project_id, array['owner', 'manager']) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;
  if v_days < 1 or v_days > 365 then
    raise exception 'LINK_BAD_DURATION' using errcode = '22023';
  end if;

  v_token := encode(extensions.gen_random_bytes(12), 'hex');

  insert into public.counter_links (project_id, token, label, expires_at, created_by)
  values (p_project_id, v_token, nullif(btrim(coalesce(p_label, '')), ''), now() + make_interval(days => v_days), v_caller)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'token', v_token, 'days', v_days);
end;
$function$;

create or replace function public.counter_link_revoke(
  p_link_id uuid,
  p_caller_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_caller uuid := coalesce(auth.uid(), case when auth.role() = 'service_role' then p_caller_user_id end);
  v_link   public.counter_links;
begin
  select * into v_link from public.counter_links where id = p_link_id for update;
  if v_link.id is null then
    raise exception 'LINK_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_caller is null or not public.has_project_role_for(v_caller, v_link.project_id, array['owner', 'manager']) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;
  update public.counter_links set revoked_at = now() where id = p_link_id;
  return jsonb_build_object('id', p_link_id, 'revoked', true);
end;
$function$;

-- ----------------------------------------------------------------------------
-- The link: resolve (public) and stamp (public, bounded)
-- ----------------------------------------------------------------------------
create or replace function public.counter_link_resolve(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_link    public.counter_links;
  v_project public.projects;
begin
  select * into v_link from public.counter_links
   where token = coalesce(p_token, '') and revoked_at is null and expires_at > now();
  if v_link.id is null then
    raise exception 'LINK_INVALID' using errcode = 'P0002';
  end if;
  select * into v_project from public.projects where id = v_link.project_id;
  return jsonb_build_object(
    'project_id', v_link.project_id,
    'store_name', v_project.name,
    'label', v_link.label,
    'expires_at', v_link.expires_at
  );
end;
$function$;

create or replace function public.counter_stamp(
  p_token text,
  p_phone text,
  p_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_link     public.counter_links;
  v_phone    text := public.loyalty_phone(p_phone);
  v_customer uuid;
  v_balance  integer;
  v_today    integer;
  c_daily    constant integer := 300;
begin
  select * into v_link from public.counter_links
   where token = coalesce(p_token, '') and revoked_at is null and expires_at > now();
  if v_link.id is null then
    raise exception 'LINK_INVALID' using errcode = 'P0002';
  end if;
  if length(v_phone) < 8 or length(v_phone) > 15 then
    raise exception 'INVALID_PHONE' using errcode = '22023';
  end if;

  -- Per-link ceiling: a stolen link is a nuisance, not a reward factory.
  select count(*) into v_today
    from public.loyalty_events e
   where e.project_id = v_link.project_id
     and e.note = 'رابط الكاشير'
     and e.created_at >= now() - interval '1 day';
  if v_today >= c_daily then
    raise exception 'LINK_RATE_LIMITED' using errcode = '22023';
  end if;

  insert into public.customers (project_id, phone, name)
  values (v_link.project_id, v_phone, nullif(btrim(coalesce(p_name, '')), ''))
  on conflict (project_id, phone) do update
    set name = coalesce(excluded.name, public.customers.name)
  returning id into v_customer;

  insert into public.loyalty_events (project_id, customer_id, kind, stamps, note)
  values (v_link.project_id, v_customer, 'earn', 1, 'رابط الكاشير');

  select coalesce(sum(stamps), 0)::integer into v_balance
    from public.loyalty_events where customer_id = v_customer;

  return jsonb_build_object('phone', v_phone, 'balance', v_balance);
end;
$function$;

revoke all on function public.counter_link_create(uuid, text, integer, uuid) from public, anon;
revoke all on function public.counter_link_revoke(uuid, uuid) from public, anon;
revoke all on function public.counter_link_resolve(text) from public;
revoke all on function public.counter_stamp(text, text, text) from public;

grant execute on function public.counter_link_create(uuid, text, integer, uuid) to authenticated, service_role;
grant execute on function public.counter_link_revoke(uuid, uuid) to authenticated, service_role;
grant execute on function public.counter_link_resolve(text) to anon, authenticated;
grant execute on function public.counter_stamp(text, text, text) to anon, authenticated;
