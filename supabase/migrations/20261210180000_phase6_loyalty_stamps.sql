-- ============================================================================
-- Phase 6 — a stamp card that lives in the database, not in a drawer
-- 2026-12-10 · pending approval
-- ============================================================================
-- A paper card gets lost, never comes back, and tells the owner nothing. This is
-- the same card keyed to the customer's phone number: the cashier types the number
-- once, the stamp is a row, and the balance is a SUM — never a counter that drifts.
--
-- The model (deliberately small):
--   • `customers` — one row per (project, phone). The phone is the identity because
--     it is what a customer gives at a counter; no account, no email, no login.
--   • `loyalty_events` — APPEND-ONLY ledger: earn (+1), redeem (−10), adjust (±n).
--     The balance is `sum(stamps)`, so an argument about a card can be settled by
--     reading the rows instead of trusting a number in the UI.
--   • Both write paths are SECURITY DEFINER RPCs that authorise the caller against
--     the project; the tables themselves grant no writes to clients.
--
-- TEN STAMPS = ONE REWARD is a constant here, not a column: a shop that wants 8 or
-- 12 asks for it, and until then a configurable target nobody edits is just a knob
-- that can silently disagree with the RPC.
--
-- NOT in this pass (each is its own decision): Apple/Google Wallet passes,
-- automatic stamping on payment, points-per-riyal, and a public card page for the
-- customer. The ledger below is what those features will read.
-- ============================================================================

create table if not exists public.customers (
  id         uuid primary key default extensions.gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  -- Digits only, 8..15: the RPC normalises before it writes, so a stored phone is
  -- always comparable (0555… and +973 555… must not become two different people).
  phone      text not null check (phone ~ '^[0-9]{8,15}$'),
  name       text check (name is null or length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (project_id, phone)
);

create index if not exists customers_project_idx
  on public.customers (project_id, created_at desc);

create table if not exists public.loyalty_events (
  id         uuid primary key default extensions.gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  kind       text not null check (kind in ('earn', 'redeem', 'adjust')),
  stamps     integer not null check (stamps <> 0 and stamps between -100 and 100),
  order_id   uuid references public.orders(id) on delete set null,
  note       text check (note is null or length(btrim(note)) between 1 and 120),
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- phase7's rule: every FK leads an index.
create index if not exists loyalty_events_customer_idx
  on public.loyalty_events (customer_id, created_at desc);
create index if not exists loyalty_events_project_idx
  on public.loyalty_events (project_id, created_at desc);
create index if not exists loyalty_events_order_idx
  on public.loyalty_events (order_id);
create index if not exists loyalty_events_actor_idx
  on public.loyalty_events (actor_user_id);

-- ----------------------------------------------------------------------------
-- RLS: the shop's staff may read its own cards; nobody writes a ledger row
-- directly. A client-insertable ledger is a client-editable balance.
-- ----------------------------------------------------------------------------
alter table public.customers enable row level security;
alter table public.loyalty_events enable row level security;

drop policy if exists customers_member_read on public.customers;
create policy customers_member_read on public.customers
  for select to authenticated
  using (public.is_project_member(project_id));

drop policy if exists loyalty_events_member_read on public.loyalty_events;
create policy loyalty_events_member_read on public.loyalty_events
  for select to authenticated
  using (public.is_project_member(project_id));

revoke all on public.customers from anon;
revoke all on public.loyalty_events from anon;
grant select on public.customers to authenticated;
grant select on public.loyalty_events to authenticated;

-- ----------------------------------------------------------------------------
-- One canonical phone, so the same person cannot hold two cards
-- ----------------------------------------------------------------------------
-- The counter types what the customer says: «35551234» one day and «+973 3555 1234»
-- the next. Stripping non-digits alone keeps the country code on one and not the
-- other, which made the same customer a NEW card on the second visit (observed in
-- the local behaviour run: ten stamps landed as balance 1). So a GCC country code is
-- dropped when what remains is a national number.
create or replace function public.loyalty_phone(p_raw text)
returns text
language sql
immutable
set search_path to 'public', 'pg_temp'
as $function$
  select case
    when length(d) between 11 and 13
     and left(d, 3) in ('973', '966', '965', '968', '974', '971', '962', '964', '967')
     and length(substr(d, 4)) between 8 and 10
    then substr(d, 4)
    else d
  end
  from (select regexp_replace(coalesce(p_raw, ''), '\D', '', 'g') as d) t;
$function$;

revoke all on function public.loyalty_phone(text) from public, anon;
grant execute on function public.loyalty_phone(text) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Write path 1 — a stamp
-- ----------------------------------------------------------------------------
create or replace function public.loyalty_add_stamp(
  p_project_id uuid,
  p_phone text,
  p_name text default null,
  p_caller_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_caller uuid := coalesce(auth.uid(), case when auth.role() = 'service_role' then p_caller_user_id end);
  v_phone  text := public.loyalty_phone(p_phone);
  v_customer uuid;
  v_name   text := nullif(btrim(coalesce(p_name, '')), '');
  v_balance integer;
begin
  if v_caller is null or not public.is_project_member_for(v_caller, p_project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;
  if length(v_phone) < 8 or length(v_phone) > 15 then
    raise exception 'INVALID_PHONE' using errcode = '22023';
  end if;

  insert into public.customers (project_id, phone, name)
  values (p_project_id, v_phone, v_name)
  on conflict (project_id, phone) do update
    -- A later visit may be the first that carries a name; an existing name is never
    -- blanked by an empty field.
    set name = coalesce(excluded.name, public.customers.name)
  returning id into v_customer;

  insert into public.loyalty_events (project_id, customer_id, kind, stamps, actor_user_id)
  values (p_project_id, v_customer, 'earn', 1, v_caller);

  select coalesce(sum(stamps), 0)::integer into v_balance
    from public.loyalty_events where customer_id = v_customer;

  return jsonb_build_object('customer_id', v_customer, 'phone', v_phone, 'balance', v_balance);
end;
$function$;

-- ----------------------------------------------------------------------------
-- Write path 2 — the reward
-- ----------------------------------------------------------------------------
create or replace function public.loyalty_redeem(
  p_project_id uuid,
  p_phone text,
  p_note text default null,
  p_caller_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_caller uuid := coalesce(auth.uid(), case when auth.role() = 'service_role' then p_caller_user_id end);
  v_phone  text := public.loyalty_phone(p_phone);
  v_customer uuid;
  v_balance integer;
  -- TEN STAMPS = ONE REWARD. One constant, read here and mirrored in the UI so the
  -- button and the refusal can never disagree about the number.
  c_target constant integer := 10;
begin
  if v_caller is null or not public.is_project_member_for(v_caller, p_project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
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
  if v_balance < c_target then
    raise exception 'INSUFFICIENT_STAMPS' using errcode = '22023';
  end if;

  insert into public.loyalty_events (project_id, customer_id, kind, stamps, note, actor_user_id)
  values (p_project_id, v_customer, 'redeem', -c_target, nullif(btrim(coalesce(p_note, '')), ''), v_caller);

  return jsonb_build_object('customer_id', v_customer, 'balance', v_balance - c_target);
end;
$function$;

revoke all on function public.loyalty_add_stamp(uuid, text, text, uuid) from public, anon;
revoke all on function public.loyalty_redeem(uuid, text, text, uuid) from public, anon;
grant execute on function public.loyalty_add_stamp(uuid, text, text, uuid) to authenticated, service_role;
grant execute on function public.loyalty_redeem(uuid, text, text, uuid) to authenticated, service_role;
