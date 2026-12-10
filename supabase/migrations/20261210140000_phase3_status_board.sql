-- ============================================================================
-- Phase 3 — the pickup board: a number, a state, and nothing else
-- 2026-12-10 · pending approval
-- ============================================================================
-- The kitchen already knows when an order is ready; the customer does not. Today
-- the only way to find out is to walk up and ask, or to sit on the phone page for
-- one order. This is the screen that answers it from across the room.
--
-- Two facts the board needs and the schema does not hold yet:
--
--   • WHEN an order became ready. `orders.status` is set to 'ready' by several
--     paths (the kitchen bump, the manual board button, a re-fire), so a trigger
--     is the only place that covers all of them — and it clears the stamp when the
--     order leaves 'ready', because an unbump genuinely reopens the ticket and a
--     stale stamp would keep a cooking order on the «جاهز» wall.
--   • HOW LONG a ready number stays up. A food truck wants 5 minutes, a dine-in
--     restaurant 20; 15 is the shipped default, not a law (spec 85 R-4.6).
--
-- PRIVACY IS THE SCHEMA'S JOB HERE: the board is public and reads only
-- `order_number`, `status` and `ready_at`. A name, a phone, an item or a total is
-- not selected anywhere, so no future UI mistake can leak one.
-- ============================================================================

alter table public.projects
  add column if not exists ready_ttl_minutes integer not null default 15
    check (ready_ttl_minutes between 1 and 120);

alter table public.orders
  add column if not exists ready_at timestamptz;

-- ----------------------------------------------------------------------------
-- When did it become ready?
-- ----------------------------------------------------------------------------
-- Not SECURITY DEFINER: it stamps a column on a row somebody else already
-- authorised, and it grants EXECUTE to nobody (a trigger fires without checking
-- it). The revoke is what keeps phase12's «only one PUBLIC executable» true.
create or replace function public.orders_stamp_ready_at() returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
begin
  if new.status = 'ready' and old.status is distinct from 'ready' then
    new.ready_at := now();
  elsif new.status <> 'ready' then
    new.ready_at := null;
  end if;
  return new;
end;
$function$;

revoke all on function public.orders_stamp_ready_at() from public, anon;

drop trigger if exists orders_stamp_ready_at_trg on public.orders;
create trigger orders_stamp_ready_at_trg
  before update of status on public.orders
  for each row execute function public.orders_stamp_ready_at();

-- Orders already sitting on a counter get a stamp, so they appear on the board
-- immediately instead of only after their next status change.
update public.orders
   set ready_at = now()
 where status = 'ready'
   and ready_at is null;

-- The board reads one day's open orders for one project, twice a minute per screen.
create index if not exists orders_status_board_idx
  on public.orders (project_id, business_date, status);
