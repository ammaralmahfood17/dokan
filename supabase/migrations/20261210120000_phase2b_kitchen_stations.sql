-- ============================================================================
-- Phase 2b — stations: the grill is not the bar, and the bar is not the pass
-- 2026-12-10 · pending approval
-- ============================================================================
-- One board works for a two-table café and fails the first time a restaurant has a
-- hot line and a cold line: both screens show every dish, and each cook scrolls past
-- the other's work. A station is what makes the board smaller.
--
-- The model, and why it is this small:
--   • `kitchen_stations` is per project (نظام: bar / grill / cold). Owners create them;
--     the app does not guess names.
--   • A dish's station lives on the PRODUCT (`products.kitchen_station_id`), because
--     that is where the routing decision really is — "شاي كرك" is a bar item every
--     time, not per order.
--   • A fire splits the round into ONE TICKET PER STATION. That is the only shape
--     that keeps bumps honest: the bar can serve its tea without touching the grill's
--     ticket, and the order still goes `ready` only when both are done.
--   • `kitchen_tickets.station` (text, unused) is replaced by `station_id`. Two
--     columns that mean "where" is one too many.
--
-- No station configured → everything falls into one ticket with `station_id = NULL`,
-- which is exactly today's single board. A café never sees the concept.
-- ============================================================================

create table if not exists public.kitchen_stations (
  id         uuid primary key default extensions.gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name       text not null check (length(btrim(name)) between 1 and 40),
  -- Sort order of the station tabs; the lowest active one is the default route.
  position   integer not null default 0,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  unique (project_id, name)
);

create index if not exists kitchen_stations_project_idx
  on public.kitchen_stations (project_id, position);

alter table public.kitchen_stations enable row level security;

drop policy if exists kitchen_stations_member_all on public.kitchen_stations;
create policy kitchen_stations_member_all on public.kitchen_stations
  for all to authenticated
  using (public.is_project_member(project_id))
  with check (public.is_project_member(project_id));

grant select, insert, update, delete on public.kitchen_stations to authenticated;
revoke all on public.kitchen_stations from anon;

-- ----------------------------------------------------------------------------
-- A dish knows where it is made
-- ----------------------------------------------------------------------------
alter table public.products
  add column if not exists kitchen_station_id uuid references public.kitchen_stations(id) on delete set null;

create index if not exists products_kitchen_station_idx
  on public.products (kitchen_station_id)
  where kitchen_station_id is not null;

-- ----------------------------------------------------------------------------
-- A ticket is (order, round, station)
-- ----------------------------------------------------------------------------
alter table public.kitchen_tickets
  add column if not exists station_id uuid references public.kitchen_stations(id) on delete set null;

alter table public.kitchen_tickets drop column if exists station;

-- NULL means "the single board", and NULLs never collide in a unique index — so the
-- key is on coalesce(station_id, a sentinel), or a stationless ticket could be fired
-- twice for the same round.
alter table public.kitchen_tickets drop constraint if exists kitchen_tickets_order_id_round_key;
create unique index if not exists kitchen_tickets_order_round_station_uq
  on public.kitchen_tickets (order_id, round, coalesce(station_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- station_id FIRST: phase7_no_permissive asserts every foreign key has an index that
-- leads with the key, and this index also serves the board's (station, project, status)
-- filter because all three columns are equality predicates.
create index if not exists kitchen_tickets_station_idx
  on public.kitchen_tickets (station_id, project_id, status);

-- ----------------------------------------------------------------------------
-- Fire: one round, one ticket per station
-- ----------------------------------------------------------------------------
-- The return type widens from one ticket to the round's tickets (uuid → uuid[]),
-- which `create or replace` refuses; nothing else in the schema calls this function,
-- and the grants are re-issued below.
drop function if exists public.fire_kitchen_ticket(uuid, text);

create or replace function public.fire_kitchen_ticket(p_order_id uuid, p_note text default null)
returns uuid[]
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_caller   uuid := auth.uid();
  v_order    public.orders;
  v_round    integer;
  v_default  uuid;
  v_ticket   uuid;
  v_tickets  uuid[] := '{}';
  v_added    integer := 0;
  v_existing uuid[] := '{}';
  v_rec      record;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_caller is null or not public.is_project_member_for(v_caller, v_order.project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;
  if v_order.status in ('cancelled', 'delivered') then
    raise exception 'ORDER_NOT_OPEN' using errcode = '22023';
  end if;

  -- The default route: the first active station by position. No stations at all
  -- leaves it NULL and the kitchen keeps one board.
  select id into v_default
    from public.kitchen_stations
   where project_id = v_order.project_id and is_active
   order by position, name
   limit 1;

  select coalesce(array_agg(id), '{}') into v_existing
    from public.kitchen_tickets
   where order_id = p_order_id and status = 'open';

  select coalesce(max(round), 0) + 1 into v_round
    from public.kitchen_tickets where order_id = p_order_id;

  -- One pass over the order's lines, grouped by the station that will cook them.
  for v_rec in
    select coalesce(p.kitchen_station_id, v_default) as station_id, count(*) as n
      from public.order_items oi
      left join public.products p on p.id = oi.product_id
     where oi.order_id = p_order_id
       and not exists (
         select 1 from public.kitchen_ticket_items ti
          where ti.order_item_id = oi.id and ti.state <> 'void'
       )
     group by 1
  loop
    insert into public.kitchen_tickets (project_id, order_id, round, station_id, fired_by, note)
    values (v_order.project_id, p_order_id, v_round, v_rec.station_id, v_caller, p_note)
    returning id into v_ticket;

    insert into public.kitchen_ticket_items
      (ticket_id, project_id, order_item_id, name, quantity, addons, notes)
    select v_ticket, v_order.project_id, oi.id, oi.product_name, oi.quantity, oi.addons, oi.notes
      from public.order_items oi
      left join public.products p on p.id = oi.product_id
     where oi.order_id = p_order_id
       and coalesce(p.kitchen_station_id, v_default) is not distinct from v_rec.station_id
       and not exists (
         select 1 from public.kitchen_ticket_items ti
          where ti.order_item_id = oi.id and ti.state <> 'void'
       );

    get diagnostics v_added = row_count;
    if v_added > 0 then
      v_tickets := v_tickets || v_ticket;
    else
      delete from public.kitchen_tickets where id = v_ticket;
    end if;
  end loop;

  -- Nothing new anywhere: the round never existed. Hand back what is on the board.
  if coalesce(array_length(v_tickets, 1), 0) = 0 then
    return v_existing;
  end if;

  update public.order_items oi
     set status = 'preparing'
   where oi.order_id = p_order_id
     and exists (
       select 1 from public.kitchen_ticket_items ti
        where ti.order_item_id = oi.id and ti.ticket_id = any (v_tickets) and ti.state <> 'void'
     );

  if v_order.status = 'pending' then
    update public.orders set status = 'preparing' where id = p_order_id;
  end if;

  return v_tickets;
end;
$function$;

revoke all on function public.fire_kitchen_ticket(uuid, text) from public, anon;
grant execute on function public.fire_kitchen_ticket(uuid, text) to authenticated, service_role;

-- Deliberately NOT here: a `kitchen_station_queue` summary RPC. The board already holds
-- its tickets (it needs their lines anyway), so the per-station counts are derived from
-- those rows and stay live through the same realtime subscription. A second read path
-- would only be a second thing to keep in step.
