-- ============================================================================
-- Phase 0 — money core: multi-tender ledger, split payments, cash rounding
-- 2026-12-09
-- ============================================================================
-- Why this ships first: `orders.total_amount` is the only money column today, and
-- `orders.payment_method` is one scalar. Once receipts, Z-reports and refunds read
-- that shape, anything else means rewriting history. Everything below is additive:
-- no existing column changes type or meaning, the POS keeps writing what it writes,
-- and every project with no rounding profile behaves exactly as before.
--
-- Three deltas from the clean-room DDL draft (`dokan-cleanroom/drafts/02`), each
-- because the real schema already owns the thing the draft proposed to add:
--   * no `orders.client_uuid` — `orders.client_request_id` is already the
--     idempotency key, unique per project (orders_client_request_id_uniq). A second
--     key would let the two disagree on the same retry.
--   * no `refunds.original_order_id` — `refunds.order_id` IS the original order.
--   * no `refunds.reason` — the column has existed since the refunds table landed.
--
-- Backfill: 988 paid orders on production (379 benefitpay, 16 cash, 593 with no
-- method recorded) become one ledger row each so that
--   sum(order_payments.amount) = sum(orders.total_amount) for paid orders
-- from the first day; the 593 unknown ones land as 'other', which is the same
-- bucket day_closures already reports as `unspecified_total`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Cash rounding profile — one active per project, off unless created
-- ----------------------------------------------------------------------------
create table if not exists public.cash_rounding_profiles (
  id          uuid primary key default extensions.gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  name        text not null default 'افتراضي',
  -- BHD carries 3 decimals, so 0.005 is half a fil: a step must stay an integer
  -- number of fils (5 / 10 / 50 / 100) or the "rounded" total cannot be stored.
  precision   numeric(6,4) not null,
  mode        text not null default 'half_up',
  only_cash   boolean not null default false,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  constraint cash_rounding_precision_ck
    check (precision in (0.005, 0.010, 0.050, 0.100)),
  constraint cash_rounding_mode_ck
    check (mode in ('half_up', 'up'))
);

-- A second active profile would make the rounded total depend on row order.
create unique index if not exists cash_rounding_profiles_one_active
  on public.cash_rounding_profiles (project_id)
  where is_active;

-- ----------------------------------------------------------------------------
-- 2. Order payments — append-only tender ledger
-- ----------------------------------------------------------------------------
create table if not exists public.order_payments (
  id            uuid primary key default extensions.gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  order_id      uuid not null references public.orders(id) on delete cascade,
  -- 'cash' | 'benefitpay' are what the app produces today; 'link' and 'other'
  -- exist so a payment link and migrated history do not force a migration.
  method        text not null,
  amount        numeric(10,3) not null,
  tendered      numeric(10,3),
  change        numeric(10,3) not null default 0,
  -- Some registers post the change as its own negative line. Revenue sums must
  -- skip those rows; `sum(amount) filter (where not is_change)` is the rule.
  is_change     boolean not null default false,
  provider_ref  text,
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  constraint order_payments_method_ck
    check (method in ('cash', 'benefitpay', 'link', 'other')),
  constraint order_payments_amount_ck  check (amount > 0),
  constraint order_payments_change_ck  check (change >= 0),
  constraint order_payments_tender_ck
    check (change = 0 or (tendered is not null and tendered >= amount)),
  constraint order_payments_tendered_ck check (tendered is null or tendered >= 0)
);

create index if not exists order_payments_order_idx
  on public.order_payments (order_id);
-- `created_by` is a FK and phase7_no_permissive asserts every FK column is the
-- FIRST column of some index; without this the fresh-database job fails.
create index if not exists order_payments_created_by_idx
  on public.order_payments (created_by)
  where created_by is not null;
create index if not exists order_payments_project_created_idx
  on public.order_payments (project_id, created_at);
-- The Z-report groups by method per business day; without this it scans the day.
create index if not exists order_payments_project_method_idx
  on public.order_payments (project_id, method, created_at)
  where not is_change;

-- A payment must belong to an order of the SAME project. `orders.id` alone is not
-- enough: a tenant-blind FK would let one project's till write into another's
-- ledger, which is the shape audit F-14 keeps finding.
create unique index if not exists orders_id_project_uq
  on public.orders (id, project_id);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'order_payments_order_project_fk') then
    alter table public.order_payments
      add constraint order_payments_order_project_fk
      foreign key (order_id, project_id)
      references public.orders (id, project_id)
      on delete cascade;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3. Money columns on orders — total_amount stays the priced truth
-- ----------------------------------------------------------------------------
alter table public.orders
  add column if not exists amount_paid    numeric(10,3) not null default 0,
  add column if not exists amount_change  numeric(10,3) not null default 0,
  add column if not exists rounding_delta numeric(10,3) not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_money_nonneg_ck') then
    alter table public.orders
      add constraint orders_money_nonneg_ck
      check (amount_paid >= 0 and amount_change >= 0);
  end if;
  -- The delta is signed (a 0.05 rounding can move the total either way) but can
  -- never exceed half of the largest step, or something is posting tax and fees
  -- into this column.
  if not exists (select 1 from pg_constraint where conname = 'orders_rounding_delta_ck') then
    alter table public.orders
      add constraint orders_rounding_delta_ck
      check (abs(rounding_delta) <= 0.05);
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 4. Refund line linkage
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables
             where table_schema = 'public' and table_name = 'refunds') then
    alter table public.refunds add column if not exists original_item_id uuid;
    -- Same FK-index rule as above: phase7 fails a foreign key with no leading index.
    create index if not exists refunds_original_item_idx
      on public.refunds (original_item_id)
      where original_item_id is not null;
    if not exists (select 1 from pg_constraint where conname = 'refunds_original_item_fk') then
      alter table public.refunds
        add constraint refunds_original_item_fk
        foreign key (original_item_id) references public.order_items(id)
        on delete set null;
    end if;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 5. The Z-report gets its own rounding line (delta is not revenue)
-- ----------------------------------------------------------------------------
alter table public.day_closures
  add column if not exists rounding_total numeric(10,3) not null default 0;

-- ----------------------------------------------------------------------------
-- 6. Backfill the ledger from what the till already recorded
-- ----------------------------------------------------------------------------
insert into public.order_payments (project_id, order_id, method, amount, created_at)
select o.project_id,
       o.id,
       case o.payment_method
         when 'cash' then 'cash'
         when 'benefitpay' then 'benefitpay'
         else 'other'
       end,
       o.total_amount,
       coalesce(o.paid_at, o.created_at)
  from public.orders o
 where o.paid_at is not null
   and o.total_amount > 0
   and not exists (select 1 from public.order_payments p where p.order_id = o.id);

-- Same backfill for the scalar columns, so a report can read amount_paid without
-- joining the ledger. Only rows that are still at the default are touched.
update public.orders o
   set amount_paid = o.total_amount
 where o.paid_at is not null
   and o.amount_paid = 0
   and o.total_amount > 0;

-- ----------------------------------------------------------------------------
-- 7. RLS — members read and append; nobody edits a tender
-- ----------------------------------------------------------------------------
alter table public.cash_rounding_profiles enable row level security;
alter table public.order_payments        enable row level security;

drop policy if exists cash_rounding_profiles_member_all on public.cash_rounding_profiles;
create policy cash_rounding_profiles_member_all on public.cash_rounding_profiles
  for all to authenticated
  using (public.is_project_member(project_id))
  with check (public.is_project_member(project_id));

-- Append-only on purpose: no UPDATE and no DELETE policy exists, so a member can
-- add a tender and cannot rewrite yesterday's takings. Corrections are new rows
-- (is_change / a refund), which is what makes the ledger auditable.
drop policy if exists order_payments_member_select on public.order_payments;
create policy order_payments_member_select on public.order_payments
  for select to authenticated
  using (public.is_project_member(project_id));

drop policy if exists order_payments_member_insert on public.order_payments;
create policy order_payments_member_insert on public.order_payments
  for insert to authenticated
  with check (public.is_project_member(project_id));

grant select, insert on public.order_payments to authenticated;
revoke update, delete on public.order_payments from authenticated, anon;
grant select, insert, update, delete on public.cash_rounding_profiles to authenticated;
revoke all on public.order_payments from anon;
revoke all on public.cash_rounding_profiles from anon;

-- ----------------------------------------------------------------------------
-- 8. Every paid path writes the ledger — extend mark_order_paid
-- ----------------------------------------------------------------------------
-- `mark_order_paid` is already the one place a consumption order becomes paid: the
-- POS route, the unpaid-orders screen and the table-session drawer all end up
-- there. Making the ledger a side effect of THAT function means no paid path can
-- forget it, instead of adding a second settlement function the next caller
-- forgets to use.
--
-- Three additions, no behaviour removed:
--   * service_role may settle. The POS route uses the admin client, which has no
--     auth.uid(); its membership check lives in the route, and the row-level
--     guards below still run.
--   * the paid flip and the tender row happen in one transaction, so a sale cannot
--     end up paid with no tender (the old two-statement route could).
--   * a sale already marked paid repairs its missing tender on the next call
--     instead of returning silently. Idempotent: the insert is skipped when a
--     non-change tender already exists.
create or replace function public.mark_order_paid(
  p_order_id uuid,
  p_payment_method text default null::text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_order public.orders;
  v_method text := nullif(btrim(coalesce(p_payment_method, '')), '');
  v_rows int := 0;
  v_is_server boolean := coalesce(auth.role(), '') = 'service_role';
begin
  if v_method is not null and v_method not in ('cash', 'benefitpay') then
    raise exception 'INVALID_PAYMENT_METHOD' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if not v_is_server and not public.is_project_member(v_order.project_id) then
    raise exception 'NOT_AUTHORIZED' using errcode = 'insufficient_privilege';
  end if;
  if v_order.service_type is not null then
    raise exception 'NOT_A_CONSUMPTION_ORDER' using errcode = 'check_violation';
  end if;
  if v_order.status = 'cancelled' then
    raise exception 'ORDER_CANCELLED' using errcode = 'check_violation';
  end if;

  if v_order.paid_at is not null then
    -- Already collected: keep the original fact, but fill a missing method if
    -- the caller now knows it (a null method is why the report had a hole).
    if v_order.payment_method is null and v_method is not null then
      update public.orders
         set payment_method = v_method,
             amount_paid = case when amount_paid = 0 then total_amount else amount_paid end
       where id = p_order_id
      returning payment_method, amount_paid into v_order.payment_method, v_order.amount_paid;
    end if;

    -- Repair: a sale collected before this migration, or by a write that failed
    -- between the flip and the ledger, gets its tender row now.
    insert into public.order_payments (project_id, order_id, method, amount, created_by)
    select v_order.project_id, p_order_id,
           coalesce(v_order.payment_method, v_method, 'other'),
           v_order.total_amount, auth.uid()
     where v_order.total_amount > 0
       and not exists (
         select 1 from public.order_payments
          where order_id = p_order_id and not is_change
       );
    get diagnostics v_rows = row_count;

    return jsonb_build_object('id', v_order.id, 'paid_at', v_order.paid_at,
                              'amount', v_order.total_amount, 'already_paid', true,
                              'payment_method', v_order.payment_method,
                              'ledger_rows_added', v_rows);
  end if;

  update public.orders
     set paid_at = now(),
         payment_method = coalesce(v_method, payment_method),
         -- Only when nothing was recorded yet: a future split-tender flow must not
         -- have its partial amount overwritten by the settle call.
         amount_paid = case when amount_paid = 0 then total_amount else amount_paid end
   where id = p_order_id
  returning paid_at, payment_method into v_order.paid_at, v_order.payment_method;

  insert into public.order_payments (project_id, order_id, method, amount, created_by)
  select v_order.project_id, p_order_id,
         coalesce(v_order.payment_method, v_method, 'other'),
         v_order.total_amount, auth.uid()
   where v_order.total_amount > 0
     and not exists (
       select 1 from public.order_payments
        where order_id = p_order_id and not is_change
     );
  get diagnostics v_rows = row_count;

  insert into public.order_audit_logs (order_id, project_id, event, actor_user_id, metadata)
  values (p_order_id, v_order.project_id, 'payment_collected', auth.uid(),
          jsonb_build_object('amount', v_order.total_amount, 'scope', 'order',
                             'session_id', v_order.session_id,
                             'payment_method', v_order.payment_method,
                             'ledger_rows_added', v_rows));

  return jsonb_build_object('id', v_order.id, 'paid_at', v_order.paid_at,
                            'amount', v_order.total_amount, 'already_paid', false,
                            'payment_method', v_order.payment_method,
                            'ledger_rows_added', v_rows);
end $function$;

-- Unchanged surface: staff sessions and the server only; anon keeps no path.
revoke all on function public.mark_order_paid(uuid, text) from public, anon;
grant execute on function public.mark_order_paid(uuid, text) to authenticated, service_role;
