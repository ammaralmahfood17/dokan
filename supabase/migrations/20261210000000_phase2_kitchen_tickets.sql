-- ============================================================================
-- Phase 2 — kitchen tickets: the prep record, not the card's colour
-- 2026-12-10 · pending approval
-- ============================================================================
-- Today `order_items.status` is one word per line, overwritten in place. That
-- cannot answer the three questions a kitchen actually asks:
--
--   • "the customer just added two dishes after I started" — needs a SECOND round,
--     with its own clock, not a mutation of the first ticket;
--   • "I cancelled the soup" — needs the line kept, voided, with a reason; a
--     deleted row is a dish the manager cannot see was ever ordered;
--   • "how long did the grill take" — needs `fired_at` and `done_at` per line.
--
-- So: `kitchen_tickets` (one per fire round per order) and `kitchen_ticket_items`
-- (append-only, per line, with its own state and timestamps). `order_items.status`
-- and `orders.status` stay, DERIVED from the tickets — every existing screen and
-- the receipt keep working unchanged.
--
-- Deliberately NOT here: stations. A ticket has a `station` column, NULL for the
-- single board; splitting bar from grill later is a value and a filter, not a
-- migration. Pricing is not re-implemented either — a void calls the existing
-- `modify_order_items`, so totals, recipe stock and the paid guard stay in one place.
-- ============================================================================

create table if not exists public.kitchen_tickets (
  id          uuid primary key default extensions.gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  order_id    uuid not null references public.orders(id) on delete cascade,
  -- The fire round: 1 is the original ticket, 2 is "they added two dishes".
  round       integer not null check (round > 0),
  status      text not null default 'open' check (status in ('open', 'served', 'cancelled')),
  station     text,
  fired_at    timestamptz not null default now(),
  fired_by    uuid,
  served_at   timestamptz,
  note        text,
  unique (order_id, round)
);

create index if not exists kitchen_tickets_board_idx
  on public.kitchen_tickets (project_id, status, fired_at);

create table if not exists public.kitchen_ticket_items (
  id            uuid primary key default extensions.gen_random_uuid(),
  ticket_id     uuid not null references public.kitchen_tickets(id) on delete cascade,
  project_id    uuid not null references public.projects(id) on delete cascade,
  -- The live line is a convenience; the snapshot below is what the ticket SAYS,
  -- and survives the line being deleted by a void.
  order_item_id uuid references public.order_items(id) on delete set null,
  name          text not null,
  quantity      integer not null check (quantity > 0),
  addons        jsonb not null default '[]'::jsonb,
  notes         text,
  state         text not null default 'queued' check (state in ('queued', 'done', 'void')),
  done_at       timestamptz,
  done_by       uuid,
  voided_at     timestamptz,
  voided_by     uuid,
  void_reason   text,
  created_at    timestamptz not null default now()
);

create index if not exists kitchen_ticket_items_ticket_idx
  on public.kitchen_ticket_items (ticket_id, state);

-- Both foreign keys need a plain covering index; the partial unique above does not
-- count (it excludes voided lines), and without these phase20's "every FK has a
-- covering index" gate fails on a fresh database.
create index if not exists kitchen_ticket_items_order_item_idx
  on public.kitchen_ticket_items (order_item_id);
create index if not exists kitchen_ticket_items_project_idx
  on public.kitchen_ticket_items (project_id);

-- A live order line sits on at most one ticket line. Without this, a double-tap on
-- "fire" or two cooks on two devices would print the same dish twice.
create unique index if not exists kitchen_ticket_items_live_line_uq
  on public.kitchen_ticket_items (order_item_id)
  where order_item_id is not null and state <> 'void';

alter table public.kitchen_tickets enable row level security;
alter table public.kitchen_ticket_items enable row level security;

drop policy if exists kitchen_tickets_member_select on public.kitchen_tickets;
create policy kitchen_tickets_member_select on public.kitchen_tickets
  for select to authenticated
  using (public.is_project_member(project_id));

drop policy if exists kitchen_ticket_items_member_select on public.kitchen_ticket_items;
create policy kitchen_ticket_items_member_select on public.kitchen_ticket_items
  for select to authenticated
  using (public.is_project_member(project_id));

-- Read-only to clients: every write below is a SECURITY DEFINER function that
-- checks membership, so a stolen token cannot rewrite the kitchen's history.
grant select on public.kitchen_tickets, public.kitchen_ticket_items to authenticated;
revoke insert, update, delete on public.kitchen_tickets, public.kitchen_ticket_items
  from authenticated, anon;
revoke all on public.kitchen_tickets, public.kitchen_ticket_items from anon;

-- ----------------------------------------------------------------------------
-- Fire: send everything not yet on a ticket as the next round
-- ----------------------------------------------------------------------------
create or replace function public.fire_kitchen_ticket(p_order_id uuid, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_caller   uuid := auth.uid();
  v_order    public.orders;
  v_round    integer;
  v_ticket   uuid;
  v_added    integer := 0;
  v_existing uuid;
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

  -- Firing twice with nothing new is not an error: two devices, one kitchen. Hand
  -- back the round already on the board instead of printing it again.
  select t.id into v_existing
    from public.kitchen_tickets t
   where t.order_id = p_order_id and t.status = 'open'
   order by t.round
   limit 1;

  select coalesce(max(round), 0) + 1 into v_round
    from public.kitchen_tickets where order_id = p_order_id;

  insert into public.kitchen_tickets (project_id, order_id, round, fired_by, note)
  values (v_order.project_id, p_order_id, v_round, v_caller, p_note)
  returning id into v_ticket;

  insert into public.kitchen_ticket_items
    (ticket_id, project_id, order_item_id, name, quantity, addons, notes)
  select v_ticket, v_order.project_id, oi.id, oi.product_name, oi.quantity, oi.addons, oi.notes
    from public.order_items oi
   where oi.order_id = p_order_id
     and not exists (
       select 1 from public.kitchen_ticket_items ti
        where ti.order_item_id = oi.id and ti.state <> 'void'
     );

  get diagnostics v_added = row_count;

  if v_added = 0 then
    -- Nothing new: drop the empty round and answer with the live ticket.
    delete from public.kitchen_tickets where id = v_ticket;
    return v_existing;
  end if;

  update public.order_items
     set status = 'preparing'
   where order_id = p_order_id and id in (
     select order_item_id from public.kitchen_ticket_items where ticket_id = v_ticket
   );

  if v_order.status = 'pending' then
    update public.orders set status = 'preparing' where id = p_order_id;
  end if;

  return v_ticket;
end;
$function$;

revoke all on function public.fire_kitchen_ticket(uuid, text) from public, anon;
grant execute on function public.fire_kitchen_ticket(uuid, text) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Bump: one dish is up
-- ----------------------------------------------------------------------------
create or replace function public.bump_kitchen_ticket_item(p_ticket_item_id uuid)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_caller  uuid := auth.uid();
  v_item    public.kitchen_ticket_items;
  v_ticket  public.kitchen_tickets;
  v_open    integer;
begin
  select * into v_item from public.kitchen_ticket_items where id = p_ticket_item_id for update;
  if not found then
    raise exception 'TICKET_ITEM_NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into v_ticket from public.kitchen_tickets where id = v_item.ticket_id for update;

  if v_caller is null or not public.is_project_member_for(v_caller, v_ticket.project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;
  if v_item.state = 'void' then
    raise exception 'ITEM_VOIDED' using errcode = '22023';
  end if;

  update public.kitchen_ticket_items
     set state = 'done', done_at = now(), done_by = v_caller
   where id = p_ticket_item_id and state = 'queued';

  update public.order_items set status = 'ready'
   where id = v_item.order_item_id;

  -- The ticket is served only when nothing on it is still queued.
  if not exists (
    select 1 from public.kitchen_ticket_items
     where ticket_id = v_ticket.id and state = 'queued'
  ) then
    update public.kitchen_tickets
       set status = 'served', served_at = now()
     where id = v_ticket.id and status = 'open';
  end if;

  -- The ORDER is ready only when no round is still open.
  select count(*) into v_open
    from public.kitchen_tickets
   where order_id = v_ticket.order_id and status = 'open';

  if v_open = 0 then
    update public.orders set status = 'ready'
     where id = v_ticket.order_id and status in ('pending', 'preparing');
    update public.order_items set status = 'ready'
     where order_id = v_ticket.order_id and status = 'preparing';
  end if;

  return v_ticket.id;
end;
$function$;

revoke all on function public.bump_kitchen_ticket_item(uuid) from public, anon;
grant execute on function public.bump_kitchen_ticket_item(uuid) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Un-bump: a dish was ticked by mistake
-- ----------------------------------------------------------------------------
create or replace function public.unbump_kitchen_ticket_item(p_ticket_item_id uuid)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_caller uuid := auth.uid();
  v_item   public.kitchen_ticket_items;
  v_ticket public.kitchen_tickets;
  v_order  public.orders;
begin
  select * into v_item from public.kitchen_ticket_items where id = p_ticket_item_id for update;
  if not found then
    raise exception 'TICKET_ITEM_NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into v_ticket from public.kitchen_tickets where id = v_item.ticket_id for update;
  select * into v_order from public.orders where id = v_ticket.order_id for update;

  if v_caller is null or not public.is_project_member_for(v_caller, v_ticket.project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;
  if v_item.state <> 'done' then
    raise exception 'ITEM_NOT_DONE' using errcode = '22023';
  end if;
  -- Once the plate left the pass, correcting the board would rewrite history for a
  -- dish the customer may already have. Undo lives before that point.
  if v_order.status not in ('preparing', 'ready') then
    raise exception 'ORDER_ALREADY_SERVED' using errcode = '22023';
  end if;

  update public.kitchen_ticket_items
     set state = 'queued', done_at = null, done_by = null
   where id = p_ticket_item_id;

  update public.kitchen_tickets set status = 'open', served_at = null where id = v_ticket.id;
  update public.orders set status = 'preparing' where id = v_order.id and status = 'ready';
  update public.order_items set status = 'preparing'
   where id = v_item.order_item_id and status = 'ready';

  return v_ticket.id;
end;
$function$;

revoke all on function public.unbump_kitchen_ticket_item(uuid) from public, anon;
grant execute on function public.unbump_kitchen_ticket_item(uuid) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Void: "don't make it" — the line stays on the ticket, the bill follows
-- ----------------------------------------------------------------------------
create or replace function public.void_kitchen_ticket_item(p_ticket_item_id uuid, p_reason text default null)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_caller uuid := auth.uid();
  v_item   public.kitchen_ticket_items;
  v_ticket public.kitchen_tickets;
  v_order  public.orders;
begin
  select * into v_item from public.kitchen_ticket_items where id = p_ticket_item_id for update;
  if not found then
    raise exception 'TICKET_ITEM_NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into v_ticket from public.kitchen_tickets where id = v_item.ticket_id for update;
  select * into v_order from public.orders where id = v_ticket.order_id for update;

  if v_caller is null or not public.is_project_member_for(v_caller, v_ticket.project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;
  if v_item.state = 'void' then
    raise exception 'ITEM_ALREADY_VOID' using errcode = '22023';
  end if;
  -- After money changed hands, taking a dish off the bill is a refund, not a void.
  if v_order.paid_at is not null then
    raise exception 'ORDER_PAID' using errcode = '22023';
  end if;

  update public.kitchen_ticket_items
     set state = 'void', voided_at = now(), voided_by = v_caller,
         void_reason = nullif(btrim(coalesce(p_reason, '')), '')
   where id = p_ticket_item_id;

  -- Pricing, recipe stock and the paid guard live in modify_order_items; a void is
  -- "this line, quantity 0" and the total is recomputed there, not here.
  if v_item.order_item_id is not null then
    perform public.modify_order_items(
      v_ticket.order_id,
      jsonb_build_array(jsonb_build_object('order_item_id', v_item.order_item_id, 'quantity', 0)),
      v_caller
    );
  end if;

  if not exists (
    select 1 from public.kitchen_ticket_items
     where ticket_id = v_ticket.id and state = 'queued'
  ) then
    update public.kitchen_tickets
       set status = case when status = 'open' then 'served' else status end,
           served_at = coalesce(served_at, now())
     where id = v_ticket.id;
  end if;

  return v_ticket.id;
end;
$function$;

revoke all on function public.void_kitchen_ticket_item(uuid, text) from public, anon;
grant execute on function public.void_kitchen_ticket_item(uuid, text) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Cancel an order that is on the board: its rounds close with it
-- ----------------------------------------------------------------------------
create or replace function public.close_tickets_on_order_cancel()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update public.kitchen_tickets
       set status = 'cancelled'
     where order_id = new.id and status = 'open';
  end if;
  return new;
end;
$function$;

revoke all on function public.close_tickets_on_order_cancel() from public, anon;

drop trigger if exists orders_close_tickets_trg on public.orders;
create trigger orders_close_tickets_trg
  after update of status on public.orders
  for each row
  execute function public.close_tickets_on_order_cancel();
