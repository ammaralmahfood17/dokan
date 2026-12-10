-- ============================================================================
-- Phase 7 — the two things a stamp card cannot do (Wave 1, 2026-12-10)
-- ============================================================================
-- The card exists (phase 6). What it cannot do is bring a NEW person in, or take
-- money up front:
--
--   • A GIFT — a customer hands stamps to a friend. The friend walks in with a code,
--     the cashier types it, and the stamps move. This is the cheapest acquisition a
--     shop has: the reward was already earned, and the recipient is standing at the
--     counter.
--   • A PREPAID PACKAGE — «30 وجبة» / «10 أكواب»: the customer pays once, the balance
--     sits in the same ledger shape as stamps, and every use is a row.
--
-- Both follow the phase-6 discipline, not a new one:
--   * balances are SUMS over append-only rows, never a counter column;
--   * every write is a SECURITY DEFINER RPC authorised against the project;
--   * clients read, they never write;
--   * every FK leads an index (phase7_no_permissive).
--
-- NOT here: Apple/Google Wallet passes (they need the shop's signing credentials),
-- automatic stamping on payment, points-per-riyal, and a public card page.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Gift: one code, one use, moves stamps between two people
-- ----------------------------------------------------------------------------
create table if not exists public.loyalty_gifts (
  id                    uuid primary key default extensions.gen_random_uuid(),
  project_id            uuid not null references public.projects(id) on delete cascade,
  from_customer_id      uuid not null references public.customers(id) on delete cascade,
  -- 6 digits: a code is read aloud at a counter, so it must be dictatable.
  code                  text not null check (code ~ '^[0-9]{6}$'),
  stamps                integer not null check (stamps between 1 and 10),
  note                  text check (note is null or length(btrim(note)) between 1 and 120),
  expires_at            timestamptz not null default now() + interval '30 days',
  claimed_by_customer_id uuid references public.customers(id) on delete set null,
  claimed_at            timestamptz,
  actor_user_id         uuid references auth.users(id) on delete set null,
  created_at            timestamptz not null default now(),
  unique (project_id, code)
);

create index if not exists loyalty_gifts_project_idx on public.loyalty_gifts (project_id, created_at desc);
create index if not exists loyalty_gifts_from_idx    on public.loyalty_gifts (from_customer_id);
create index if not exists loyalty_gifts_claimed_idx on public.loyalty_gifts (claimed_by_customer_id);
create index if not exists loyalty_gifts_actor_idx   on public.loyalty_gifts (actor_user_id);

alter table public.loyalty_gifts enable row level security;
drop policy if exists loyalty_gifts_member_read on public.loyalty_gifts;
create policy loyalty_gifts_member_read on public.loyalty_gifts
  for select to authenticated
  using (public.is_project_member(project_id));

revoke all on public.loyalty_gifts from anon;
grant select on public.loyalty_gifts to authenticated;

-- ----------------------------------------------------------------------------
-- Prepaid packages: the definition, then every sale and every use as a row
-- ----------------------------------------------------------------------------
create table if not exists public.prepaid_packages (
  id          uuid primary key default extensions.gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  name        text not null check (length(btrim(name)) between 1 and 60),
  description text check (description is null or length(btrim(description)) between 1 and 160),
  price       numeric(12,3) not null check (price >= 0),
  credits     integer not null check (credits between 1 and 1000),
  is_active   boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);

create index if not exists prepaid_packages_project_idx
  on public.prepaid_packages (project_id, sort_order);

create table if not exists public.prepaid_events (
  id           uuid primary key default extensions.gen_random_uuid(),
  project_id   uuid not null references public.projects(id) on delete cascade,
  customer_id  uuid not null references public.customers(id) on delete cascade,
  package_id   uuid not null references public.prepaid_packages(id) on delete restrict,
  kind         text not null check (kind in ('sale', 'redeem', 'adjust')),
  credits      integer not null check (credits <> 0 and credits between -1000 and 1000),
  amount_paid  numeric(12,3) check (amount_paid is null or amount_paid >= 0),
  note         text check (note is null or length(btrim(note)) between 1 and 120),
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now()
);

create index if not exists prepaid_events_customer_idx on public.prepaid_events (customer_id, created_at desc);
create index if not exists prepaid_events_project_idx  on public.prepaid_events (project_id, created_at desc);
create index if not exists prepaid_events_package_idx  on public.prepaid_events (package_id);
create index if not exists prepaid_events_actor_idx    on public.prepaid_events (actor_user_id);

alter table public.prepaid_packages enable row level security;
alter table public.prepaid_events enable row level security;

drop policy if exists prepaid_packages_member_all on public.prepaid_packages;
-- The owner edits the package list itself (a catalogue, not money); RLS still
-- decides WHO, and the sales/uses go through the RPCs below.
create policy prepaid_packages_member_all on public.prepaid_packages
  for all to authenticated
  using (public.is_project_member(project_id))
  with check (public.is_project_member(project_id));

drop policy if exists prepaid_events_member_read on public.prepaid_events;
create policy prepaid_events_member_read on public.prepaid_events
  for select to authenticated
  using (public.is_project_member(project_id));

revoke all on public.prepaid_packages from anon;
revoke all on public.prepaid_events from anon;
grant select, insert, update, delete on public.prepaid_packages to authenticated;
grant select on public.prepaid_events to authenticated;

-- ----------------------------------------------------------------------------
-- RPC: create a gift (the giver's balance is debited immediately)
-- ----------------------------------------------------------------------------
create or replace function public.loyalty_gift_create(
  p_project_id uuid,
  p_phone text,
  p_stamps integer default 1,
  p_note text default null,
  p_caller_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_caller   uuid := coalesce(auth.uid(), case when auth.role() = 'service_role' then p_caller_user_id end);
  v_phone    text := public.loyalty_phone(p_phone);
  v_customer uuid;
  v_balance  integer;
  v_code     text;
  v_tries    integer := 0;
begin
  if v_caller is null or not public.is_project_member_for(v_caller, p_project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;
  if p_stamps is null or p_stamps < 1 or p_stamps > 10 then
    raise exception 'GIFT_BAD_AMOUNT' using errcode = '22023';
  end if;

  select id into v_customer
    from public.customers
   where project_id = p_project_id and phone = v_phone
   for update;
  if not found then
    raise exception 'CUSTOMER_NOT_FOUND' using errcode = 'P0002';
  end if;

  select coalesce(sum(stamps), 0)::integer into v_balance
    from public.loyalty_events where customer_id = v_customer;
  if v_balance < p_stamps then
    raise exception 'INSUFFICIENT_STAMPS' using errcode = '22023';
  end if;

  -- A 6-digit code that is dictatable. Retry on the (rare) collision instead of
  -- failing a counter interaction on a random draw.
  loop
    v_tries := v_tries + 1;
    v_code := lpad((floor(random() * 1000000))::integer::text, 6, '0');
    begin
      insert into public.loyalty_gifts (project_id, from_customer_id, code, stamps, note, actor_user_id)
      values (p_project_id, v_customer, v_code, p_stamps, nullif(btrim(coalesce(p_note, '')), ''), v_caller);
      exit;
    exception when unique_violation then
      if v_tries >= 5 then raise; end if;
    end;
  end loop;

  -- The stamps leave the giver now, not at claim time: a card that spends the same
  -- stamps twice is the failure mode this table exists to prevent.
  insert into public.loyalty_events (project_id, customer_id, kind, stamps, note, actor_user_id)
  values (p_project_id, v_customer, 'adjust', -p_stamps, 'هدية أختام', v_caller);

  return jsonb_build_object(
    'code', v_code,
    'stamps', p_stamps,
    'balance', v_balance - p_stamps,
    'customer_id', v_customer
  );
end;
$function$;

-- ----------------------------------------------------------------------------
-- RPC: claim a gift (the recipient's balance is credited here)
-- ----------------------------------------------------------------------------
create or replace function public.loyalty_gift_claim(
  p_project_id uuid,
  p_code text,
  p_phone text,
  p_caller_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_caller   uuid := coalesce(auth.uid(), case when auth.role() = 'service_role' then p_caller_user_id end);
  v_phone    text := public.loyalty_phone(p_phone);
  v_gift     public.loyalty_gifts;
  v_customer uuid;
  v_balance  integer;
begin
  if v_caller is null or not public.is_project_member_for(v_caller, p_project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;
  if coalesce(p_code, '') !~ '^[0-9]{6}$' then
    raise exception 'GIFT_BAD_CODE' using errcode = '22023';
  end if;

  select * into v_gift
    from public.loyalty_gifts
   where project_id = p_project_id and code = p_code
   for update;
  if not found then
    raise exception 'GIFT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_gift.claimed_at is not null then
    raise exception 'GIFT_ALREADY_CLAIMED' using errcode = '22023';
  end if;
  if v_gift.expires_at < now() then
    raise exception 'GIFT_EXPIRED' using errcode = '22023';
  end if;

  insert into public.customers (project_id, phone)
  values (p_project_id, v_phone)
  on conflict (project_id, phone) do update set phone = excluded.phone
  returning id into v_customer;

  insert into public.loyalty_events (project_id, customer_id, kind, stamps, note, actor_user_id)
  values (p_project_id, v_customer, 'adjust', v_gift.stamps, 'أختام هدية', v_caller);

  update public.loyalty_gifts
     set claimed_by_customer_id = v_customer,
         claimed_at = now()
   where id = v_gift.id;

  select coalesce(sum(stamps), 0)::integer into v_balance
    from public.loyalty_events where customer_id = v_customer;

  return jsonb_build_object('customer_id', v_customer, 'phone', v_phone, 'balance', v_balance, 'stamps', v_gift.stamps);
end;
$function$;

-- ----------------------------------------------------------------------------
-- RPC: sell a package, and spend one credit from it
-- ----------------------------------------------------------------------------
create or replace function public.prepaid_sell(
  p_project_id uuid,
  p_phone text,
  p_package_id uuid,
  p_note text default null,
  p_caller_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_caller   uuid := coalesce(auth.uid(), case when auth.role() = 'service_role' then p_caller_user_id end);
  v_phone    text := public.loyalty_phone(p_phone);
  v_package  public.prepaid_packages;
  v_customer uuid;
  v_balance  integer;
begin
  if v_caller is null or not public.is_project_member_for(v_caller, p_project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;

  select * into v_package
    from public.prepaid_packages
   where id = p_package_id and project_id = p_project_id and is_active;
  if not found then
    raise exception 'PACKAGE_NOT_FOUND' using errcode = 'P0002';
  end if;

  insert into public.customers (project_id, phone)
  values (p_project_id, v_phone)
  on conflict (project_id, phone) do update set phone = excluded.phone
  returning id into v_customer;

  insert into public.prepaid_events (project_id, customer_id, package_id, kind, credits, amount_paid, note, actor_user_id)
  values (p_project_id, v_customer, p_package_id, 'sale', v_package.credits, v_package.price,
          nullif(btrim(coalesce(p_note, '')), ''), v_caller);

  select coalesce(sum(credits), 0)::integer into v_balance
    from public.prepaid_events where customer_id = v_customer and package_id = p_package_id;

  return jsonb_build_object('customer_id', v_customer, 'phone', v_phone, 'credits', v_balance, 'package_id', p_package_id);
end;
$function$;

create or replace function public.prepaid_redeem(
  p_project_id uuid,
  p_phone text,
  p_package_id uuid,
  p_note text default null,
  p_caller_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public, pg_temp'
as $function$
declare
  v_caller   uuid := coalesce(auth.uid(), case when auth.role() = 'service_role' then p_caller_user_id end);
  v_phone    text := public.loyalty_phone(p_phone);
  v_customer uuid;
  v_balance  integer;
begin
  if v_caller is null or not public.is_project_member_for(v_caller, p_project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;

  select id into v_customer
    from public.customers
   where project_id = p_project_id and phone = v_phone;
  if not found then
    raise exception 'CUSTOMER_NOT_FOUND' using errcode = 'P0002';
  end if;

  select coalesce(sum(credits), 0)::integer into v_balance
    from public.prepaid_events
   where customer_id = v_customer and package_id = p_package_id;
  if v_balance < 1 then
    raise exception 'NO_CREDITS_LEFT' using errcode = '22023';
  end if;

  insert into public.prepaid_events (project_id, customer_id, package_id, kind, credits, note, actor_user_id)
  values (p_project_id, v_customer, p_package_id, 'redeem', -1,
          nullif(btrim(coalesce(p_note, '')), ''), v_caller);

  return jsonb_build_object('customer_id', v_customer, 'credits', v_balance - 1, 'package_id', p_package_id);
end;
$function$;

revoke all on function public.loyalty_gift_create(uuid, text, integer, text, uuid) from public, anon;
revoke all on function public.loyalty_gift_claim(uuid, text, text, uuid) from public, anon;
revoke all on function public.prepaid_sell(uuid, text, uuid, text, uuid) from public, anon;
revoke all on function public.prepaid_redeem(uuid, text, uuid, text, uuid) from public, anon;

grant execute on function public.loyalty_gift_create(uuid, text, integer, text, uuid) to authenticated, service_role;
grant execute on function public.loyalty_gift_claim(uuid, text, text, uuid) to authenticated, service_role;
grant execute on function public.prepaid_sell(uuid, text, uuid, text, uuid) to authenticated, service_role;
grant execute on function public.prepaid_redeem(uuid, text, uuid, text, uuid) to authenticated, service_role;
