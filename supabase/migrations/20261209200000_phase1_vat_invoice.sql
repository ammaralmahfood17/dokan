-- ============================================================================
-- Phase 1 — Bahrain VAT invoice (launch blocker)
-- 2026-12-09 · pending approval
-- ============================================================================
-- Bahrain has NO e-invoicing mandate and NO QR requirement in force (NBR's B2B
-- regime is announced but unlegislated — see dokan-cleanroom/drafts/01). What IS
-- mandatory since 2019 is a proper VAT invoice, kept 10 years. So this is not
-- "e-invoicing": it is a compliant document plus an immutable snapshot shaped so
-- a future NBR adapter is an adapter, not a rewrite.
--
-- Prices in this product are a single number per product: retail BHD, VAT
-- INCLUSIVE. So the invoice extracts the tax instead of adding it:
--   vat = round(gross * rate / (100 + rate), 3)   net = gross - vat
-- which keeps net + vat = gross to the fil, the identity an inspector checks.
--
-- Nothing changes for a merchant who has not registered: `projects.vat_rate` is
-- NULL by default, the invoice is stored with vat = 0 and `fiscal_title = 'none'`
-- (spec 60 AC 3 — no fiscal header without a VAT number), and no existing figure
-- moves. Turning it on is a settings change, not a migration.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Supplier identity + tax rate on the project
-- ----------------------------------------------------------------------------
alter table public.projects
  add column if not exists legal_name_ar   text,
  add column if not exists legal_name_en   text,
  add column if not exists vat_number      text,
  add column if not exists cr_number       text,
  add column if not exists address_ar      text,
  add column if not exists address_en      text,
  add column if not exists receipt_footer_ar text,
  add column if not exists receipt_footer_en text,
  -- NULL = not VAT-registered (the default). 0 would claim a registered seller
  -- charging nothing, which is a different legal statement.
  add column if not exists vat_rate        numeric(5,2);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'projects_vat_rate_ck') then
    alter table public.projects
      add constraint projects_vat_rate_ck
      check (vat_rate is null or (vat_rate >= 0 and vat_rate <= 100));
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 2. Tax split + buyer block on the order
-- ----------------------------------------------------------------------------
alter table public.orders
  add column if not exists net_amount  numeric(10,3),
  add column if not exists vat_amount  numeric(10,3),
  -- Filled only for a full tax invoice (corporate buyer / delivery). A walk-in
  -- gets the simplified form, which carries no buyer block (spec 60 §4).
  add column if not exists customer_name    text,
  add column if not exists customer_vat     text,
  add column if not exists customer_address text;

-- ----------------------------------------------------------------------------
-- 3. The immutable invoice snapshot (10-year retention)
-- ----------------------------------------------------------------------------
create table if not exists public.invoices (
  id             uuid primary key default extensions.gen_random_uuid(),
  project_id     uuid not null references public.projects(id) on delete restrict,
  order_id       uuid not null references public.orders(id) on delete restrict,
  -- Serial, human-readable, per project: YYYYMMDD-##### from the day + order number.
  number         text not null,
  issued_at      timestamptz not null default now(),
  -- 'simplified' | 'full' | 'none' — the title the printed document carries.
  fiscal_title   text not null,
  payload        jsonb not null,
  hash           text not null,
  status         text not null default 'issued',
  -- Reserved for whatever identifier NBR calls it, so a transmitter never has to
  -- touch `orders` or rewrite a payload.
  external_id    text,
  constraint invoices_title_ck  check (fiscal_title in ('simplified', 'full', 'none')),
  constraint invoices_status_ck check (status in ('issued', 'void'))
);

create unique index if not exists invoices_order_uq on public.invoices (order_id);
create unique index if not exists invoices_number_uq on public.invoices (project_id, number);
create index if not exists invoices_project_issued_idx on public.invoices (project_id, issued_at desc);

alter table public.invoices enable row level security;

-- Read-only to members: an invoice is written by the definer function below and
-- never edited afterwards. `delete restrict` on both FKs keeps the 10-year claim.
drop policy if exists invoices_member_select on public.invoices;
create policy invoices_member_select on public.invoices
  for select to authenticated
  using (public.is_project_member(project_id));

grant select on public.invoices to authenticated;
revoke insert, update, delete on public.invoices from authenticated, anon;
revoke all on public.invoices from anon;

-- ----------------------------------------------------------------------------
-- 4. Issue the snapshot
-- ----------------------------------------------------------------------------
create or replace function public.issue_invoice(p_order_id uuid)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_order    public.orders;
  v_project  public.projects;
  v_existing uuid;
  v_rate     numeric;
  v_gross    numeric(12,3);
  v_vat      numeric(12,3);
  v_net      numeric(12,3);
  v_title    text;
  v_number   text;
  v_lines    jsonb;
  v_payload  jsonb;
  v_line_sum numeric(12,3);
  v_paid     numeric(12,3);
  v_change   numeric(12,3);
  v_methods  text;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  select id into v_existing from public.invoices where order_id = p_order_id;
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_project from public.projects where id = v_order.project_id;
  v_rate := v_project.vat_rate;
  v_gross := round(coalesce(v_order.total_amount, 0), 3);

  if v_rate is null or v_project.vat_number is null then
    -- Not registered, or registered with no number to print: ordinary receipt.
    v_vat := 0;
    v_net := v_gross;
    v_title := 'none';
  else
    v_vat := round(v_gross * v_rate / (100 + v_rate), 3);
    v_net := round(v_gross - v_vat, 3);
    -- A buyer with a VAT number gets the full tax invoice; a walk-in does not.
    v_title := case when nullif(btrim(coalesce(v_order.customer_vat, '')), '') is not null
                    then 'full' else 'simplified' end;
  end if;

  -- Per-line split. Each line carries the gross it was sold at; net and VAT are
  -- derived from it, and the rounding residual is pushed onto the LARGEST line so
  -- that sum(line vat) equals the document's VAT exactly (a receipt whose lines
  -- do not add up is the first thing an inspector checks).
  -- The line NAME comes from `order_items.product_name`, the snapshot taken at
  -- sale time, never from the live product row: a rename must not rewrite a
  -- historic receipt (10-year retention).
  with items as (
    select oi.id,
           oi.product_name as name,
           oi.quantity,
           oi.unit_price,
           oi.addons,
           round(oi.unit_price * oi.quantity, 3) as line_gross
      from public.order_items oi
     where oi.order_id = p_order_id
  ), split as (
    select name, quantity, unit_price, addons, line_gross,
           case when v_rate is null then line_gross
                else round((line_gross * 100) / (100 + v_rate), 3) end as line_net
      from items
  )
  select jsonb_agg(jsonb_build_object(
           'name', s.name,
           'quantity', s.quantity,
           'unit_price_gross', s.unit_price,
           'line_gross', s.line_gross,
           'line_net', s.line_net,
           'line_vat', round(s.line_gross - s.line_net, 3),
           'addons', coalesce(s.addons, '[]'::jsonb)
         ) order by s.line_gross desc, s.name),
         coalesce(sum(round(s.line_gross - s.line_net, 3)), 0)
    into v_lines, v_line_sum
    from split s;

  v_lines := coalesce(v_lines, '[]'::jsonb);

  -- Residual: make the lines add to the document instead of nearly adding to it.
  if v_rate is not null and jsonb_array_length(v_lines) > 0 and v_line_sum <> v_vat then
    v_lines := jsonb_set(
      v_lines,
      array['0', 'line_vat']::text[],
      to_jsonb(round((v_lines->0->>'line_vat')::numeric + (v_vat - v_line_sum), 3))
    );
    v_lines := jsonb_set(
      v_lines,
      array['0', 'line_net']::text[],
      to_jsonb(round((v_lines->0->>'line_gross')::numeric - (v_lines->0->>'line_vat')::numeric, 3))
    );
  end if;

  select coalesce(sum(amount) filter (where method = 'cash'), 0),
         coalesce(sum(amount) filter (where method = 'benefitpay'), 0)
    into v_paid, v_change
    from public.order_payments where order_id = p_order_id and not is_change;
  select string_agg(distinct method, '/' order by method)
    into v_methods
    from public.order_payments where order_id = p_order_id and not is_change;

  v_number := to_char(coalesce(v_order.business_date, v_order.created_at::date), 'YYYYMMDD')
              || '-' || lpad(coalesce(v_order.order_number, 0)::text, 5, '0');

  v_payload := jsonb_build_object(
    'schema', 'dokan.invoice/1',
    'fiscal_title', v_title,
    'invoice', jsonb_build_object(
      'number', v_number,
      'order_number', v_order.order_number,
      'business_day', coalesce(v_order.business_date, v_order.created_at::date),
      -- The document's clock is the sale's, not the printing time.
      'issued_at', coalesce(v_order.paid_at, v_order.created_at),
      'currency', v_project.currency,
      'timezone', 'Asia/Bahrain'
    ),
    'seller', jsonb_build_object(
      'name_ar', v_project.legal_name_ar,
      'name_en', v_project.legal_name_en,
      'vat_number', v_project.vat_number,
      'cr_number', v_project.cr_number,
      'address_ar', v_project.address_ar,
      'address_en', v_project.address_en,
      'vat_rate', v_rate,
      'footer_ar', v_project.receipt_footer_ar,
      'footer_en', v_project.receipt_footer_en
    ),
    'buyer', case when v_title = 'full' then jsonb_build_object(
      'name', v_order.customer_name,
      'vat_number', v_order.customer_vat,
      'address', v_order.customer_address
    ) else null end,
    'lines', v_lines,
    'totals', jsonb_build_object(
      'net', v_net,
      'vat', v_vat,
      'gross', v_gross,
      'rounding_delta', coalesce(v_order.rounding_delta, 0),
      'amount_paid', coalesce(v_order.amount_paid, 0),
      'change', coalesce(v_order.amount_change, 0),
      'payment_methods', v_methods,
      -- Prices in this product are VAT inclusive; the document says so rather
      -- than leaving the reader to wonder where the tax came from.
      'prices_include_vat', v_rate is not null
    )
  );

  insert into public.invoices (project_id, order_id, number, fiscal_title, payload, hash, issued_at)
  values (v_project.id, p_order_id, v_number, v_title, v_payload,
          encode(extensions.digest(v_payload::text, 'sha256'), 'hex'),
          coalesce(v_order.paid_at, now()))
  on conflict (order_id) do nothing
  returning id into v_existing;

  if v_existing is null then
    select id into v_existing from public.invoices where order_id = p_order_id;
  end if;

  update public.orders
     set net_amount = v_net, vat_amount = v_vat
   where id = p_order_id and (net_amount is null or vat_amount is null);

  return v_existing;
end;
$function$;

revoke all on function public.issue_invoice(uuid) from public, anon;
grant execute on function public.issue_invoice(uuid) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. Every settled sale gets its snapshot, without touching the callers
-- ----------------------------------------------------------------------------
-- A trigger rather than an edit inside mark_order_paid/settle_order_payments: one
-- place covers the POS route, the unpaid screen, the table drawer and whatever
-- settles money next, and cannot be forgotten by a new caller.
create or replace function public.orders_issue_invoice()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  -- The snapshot must never be able to fail the sale: money already moved.
  begin
    perform public.issue_invoice(new.id);
  exception when others then
    raise warning 'issue_invoice failed for order %: %', new.id, sqlerrm;
  end;
  return new;
end;
$function$;

-- A trigger function needs no EXECUTE grant (the trigger machinery calls it as the
-- table owner), and Postgres grants PUBLIC by default: revoke it, or the
-- pre-auth EXECUTE gate in phase7 flags a function nobody can reach anyway.
revoke all on function public.orders_issue_invoice() from public, anon;

drop trigger if exists orders_issue_invoice_trg on public.orders;
create trigger orders_issue_invoice_trg
  after update of paid_at on public.orders
  for each row
  when (old.paid_at is null and new.paid_at is not null)
  execute function public.orders_issue_invoice();
