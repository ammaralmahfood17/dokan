-- ============================================================================
-- Phase 8 — a queue that tells the customer where they stand (Wave 2, 2026-12-10)
-- ============================================================================
-- The competitor sells «قائمة انتظار» as a separate product; the mechanism is the
-- same as the pager: a number the customer can see, and a staff button that moves
-- them forward. What it must NOT be is a second source of truth about the shop's
-- floor — this table is about PEOPLE WAITING, not about tables or orders.
--
-- The customer joins from a public link with a phone and a party size; the row is
-- theirs by an unguessable token (the phone alone is not a credential — anyone can
-- type someone else's number). Staff call and seat them; the customer sees the
-- position and the state through the same token.
--
-- Also in this file: the shop's delivery-app links (jahez / keeta / hungerstation),
-- which is the smallest honest answer to «our menu sends people to an app».
--
-- Guards that matter: one ACTIVE entry per phone per shop (a double tap must not
-- put the same person in the queue twice), a ceiling on the queue so the public
-- RPC cannot be used to fill the table, and every FK indexed.
-- ============================================================================

create table if not exists public.waitlist_entries (
  id            uuid primary key default extensions.gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  phone         text not null check (phone ~ '^[0-9]{8,15}$'),
  name          text check (name is null or length(btrim(name)) between 1 and 40),
  party_size    integer not null default 1 check (party_size between 1 and 30),
  status        text not null default 'waiting'
                check (status in ('waiting', 'called', 'seated', 'no_show', 'cancelled')),
  -- The customer's credential: a link they can reopen. 24 hex characters.
  token         text not null unique check (token ~ '^[0-9a-f]{24}$'),
  called_at     timestamptz,
  seated_at     timestamptz,
  closed_by     uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now()
);

create index if not exists waitlist_project_status_idx
  on public.waitlist_entries (project_id, status, created_at);
create index if not exists waitlist_project_phone_idx
  on public.waitlist_entries (project_id, phone);
create index if not exists waitlist_closed_by_idx
  on public.waitlist_entries (closed_by);

-- ONE active place per phone. Without this, a customer who taps «انضم» twice (or
-- reloads) is counted twice and the shop calls a party that is not there.
create unique index if not exists waitlist_one_active_per_phone
  on public.waitlist_entries (project_id, phone)
  where status in ('waiting', 'called');

alter table public.waitlist_entries enable row level security;

drop policy if exists waitlist_member_read on public.waitlist_entries;
create policy waitlist_member_read on public.waitlist_entries
  for select to authenticated
  using (public.is_project_member(project_id));

revoke all on public.waitlist_entries from anon;
grant select on public.waitlist_entries to authenticated;

-- ----------------------------------------------------------------------------
-- Delivery app links: the shop already has them, we just have nowhere to put them
-- ----------------------------------------------------------------------------
alter table public.projects
  add column if not exists delivery_apps jsonb not null default '{}'::jsonb;

-- anon reads projects through a column-scoped grant (0000_init §0006).
grant select (delivery_apps) on table public.projects to anon;
grant update (delivery_apps) on table public.projects to authenticated;

comment on column public.projects.delivery_apps is
  'Ordering-app links keyed by app (jahez/keeta/hungerstation/talabat). {} = none. Wave 2, 2026-12-10.';

-- ----------------------------------------------------------------------------
-- Public: join the queue (anon), read your position (anon), leave (anon)
-- ----------------------------------------------------------------------------
create or replace function public.waitlist_join(
  p_slug text,
  p_phone text,
  p_name text default null,
  p_party_size integer default 1
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_project uuid;
  v_phone   text := public.loyalty_phone(p_phone);
  v_entry   public.waitlist_entries;
  v_waiting integer;
  c_max_waiting constant integer := 200;
begin
  select id into v_project from public.projects
   where slug = p_slug and is_active and public.is_project_publicly_available(p_slug);
  if v_project is null then
    raise exception 'STORE_NOT_AVAILABLE' using errcode = 'P0002';
  end if;
  if length(v_phone) < 8 or length(v_phone) > 15 then
    raise exception 'INVALID_PHONE' using errcode = '22023';
  end if;
  if p_party_size is null or p_party_size < 1 or p_party_size > 30 then
    raise exception 'INVALID_PARTY_SIZE' using errcode = '22023';
  end if;

  select count(*) into v_waiting from public.waitlist_entries
   where project_id = v_project and status in ('waiting', 'called');
  if v_waiting >= c_max_waiting then
    raise exception 'WAITLIST_FULL' using errcode = '22023';
  end if;

  -- Idempotent by phone: a reload returns the SAME place, never a second one.
  insert into public.waitlist_entries (project_id, phone, name, party_size, token)
  values (v_project, v_phone, nullif(btrim(coalesce(p_name, '')), ''), p_party_size,
          encode(extensions.gen_random_bytes(12), 'hex'))
  on conflict (project_id, phone) where status in ('waiting', 'called') do nothing
  returning * into v_entry;

  if v_entry.id is null then
    select * into v_entry from public.waitlist_entries
     where project_id = v_project and phone = v_phone and status in ('waiting', 'called')
     limit 1;
  end if;

  return jsonb_build_object(
    'token', v_entry.token,
    'status', v_entry.status,
    'party_size', v_entry.party_size,
    'ahead', (
      select count(*) from public.waitlist_entries w
       where w.project_id = v_project and w.status = 'waiting'
         and w.created_at < v_entry.created_at
    )
  );
end;
$function$;

create or replace function public.waitlist_status(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_entry public.waitlist_entries;
begin
  select * into v_entry from public.waitlist_entries where token = coalesce(p_token, '');
  if v_entry.id is null then
    raise exception 'ENTRY_NOT_FOUND' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'status', v_entry.status,
    'party_size', v_entry.party_size,
    'position', case
      when v_entry.status <> 'waiting' then null
      else (
        select count(*) from public.waitlist_entries w
         where w.project_id = v_entry.project_id and w.status = 'waiting'
           and w.created_at < v_entry.created_at
      )
    end
  );
end;
$function$;

create or replace function public.waitlist_leave(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_entry public.waitlist_entries;
begin
  update public.waitlist_entries
     set status = 'cancelled'
   where token = coalesce(p_token, '') and status in ('waiting', 'called')
  returning * into v_entry;
  if v_entry.id is null then
    raise exception 'ENTRY_NOT_FOUND' using errcode = 'P0002';
  end if;
  return jsonb_build_object('status', v_entry.status);
end;
$function$;

-- ----------------------------------------------------------------------------
-- Staff: call the next party, seat them, or mark them absent
-- ----------------------------------------------------------------------------
create or replace function public.waitlist_advance(
  p_entry_id uuid,
  p_action text,
  p_caller_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_caller uuid := coalesce(auth.uid(), case when auth.role() = 'service_role' then p_caller_user_id end);
  v_entry  public.waitlist_entries;
begin
  select * into v_entry from public.waitlist_entries where id = p_entry_id for update;
  if v_entry.id is null then
    raise exception 'ENTRY_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_caller is null or not public.is_project_member_for(v_caller, v_entry.project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;

  if p_action = 'call' and v_entry.status = 'waiting' then
    update public.waitlist_entries
       set status = 'called', called_at = now(), closed_by = v_caller
     where id = p_entry_id returning * into v_entry;
  elsif p_action = 'seat' and v_entry.status in ('waiting', 'called') then
    update public.waitlist_entries
       set status = 'seated', seated_at = now(), closed_by = v_caller
     where id = p_entry_id returning * into v_entry;
  elsif p_action = 'no_show' and v_entry.status in ('waiting', 'called') then
    update public.waitlist_entries
       set status = 'no_show', closed_by = v_caller
     where id = p_entry_id returning * into v_entry;
  else
    raise exception 'BAD_TRANSITION' using errcode = '22023';
  end if;

  return jsonb_build_object('id', v_entry.id, 'status', v_entry.status);
end;
$function$;

revoke all on function public.waitlist_join(text, text, text, integer) from public;
revoke all on function public.waitlist_status(text) from public;
revoke all on function public.waitlist_leave(text) from public;
revoke all on function public.waitlist_advance(uuid, text, uuid) from public, anon;

-- The customer has no account: these three are the anonymous doors, and the token
-- is what proves the row is theirs.
grant execute on function public.waitlist_join(text, text, text, integer) to anon, authenticated;
grant execute on function public.waitlist_status(text) to anon, authenticated;
grant execute on function public.waitlist_leave(text) to anon, authenticated;
grant execute on function public.waitlist_advance(uuid, text, uuid) to authenticated, service_role;
