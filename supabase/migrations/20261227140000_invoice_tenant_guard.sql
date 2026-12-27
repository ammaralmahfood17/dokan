-- ============================================================================
-- Invoices and credit notes belong to the store that made the sale
-- 2026-12-27 (audit bug-audit-2026-12-27.md §2)
-- ============================================================================
-- `issue_invoice` and `issue_credit_note` are SECURITY DEFINER and read
-- `public.orders` by id with no membership test, while EXECUTE is granted to
-- `authenticated`. So any signed-in account that learns an order UUID — the receipt
-- page puts it in the URL — could issue a numbered tax invoice, or a credit note that
-- cancels a sale, inside another merchant's books. RLS never runs: the definer owns
-- the table.
--
-- The guard below refuses a signed-in caller who is not a member of the order's project,
-- before any row is written. `auth.uid() is null` is the service_role / anon path that the
-- QR guest receipt uses, and it keeps working exactly as before.
--
-- Re-issued in full rather than patched: a plpgsql body cannot be altered in place, so
-- each function is restated with the same body and one new guard. Everything else —
-- the VAT split, the rounding of the last line, the idempotent return of an existing
-- invoice — is byte-for-byte what shipped before.
-- ============================================================================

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

  -- Tenancy guard (audit 2026-12-27 §2). SECURITY DEFINER bypasses the RLS that would
  -- otherwise scope this order to the caller's projects, so a signed-in user who learns an
  -- order UUID could mint a tax invoice — or a credit note — in another store's books.
  -- service_role (auth.uid() is null) keeps its path, and a member of the order's own
  -- project keeps theirs; everyone else is refused before a single row is written.
  if auth.uid() is not null and not public.is_project_member(v_order.project_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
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

  insert into public.invoices (project_id, order_id, number, fiscal_title, payload, hash, issued_at, kind)
  values (v_project.id, p_order_id, v_number, v_title, v_payload,
          encode(extensions.digest(v_payload::text, 'sha256'), 'hex'),
          coalesce(v_order.paid_at, now()), 'invoice')
  on conflict (order_id, kind) do nothing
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

create or replace function public.issue_credit_note(p_order_id uuid, p_reason text default null)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_order    public.orders;
  v_invoice  public.invoices;
  v_refund   public.refunds;
  v_existing uuid;
  v_payload  jsonb;
  v_number   text;
  v_lines    jsonb;
  v_net      numeric(12,3);
  v_vat      numeric(12,3);
  v_gross    numeric(12,3);
  v_rate     numeric;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  -- Tenancy guard (audit 2026-12-27 §2). SECURITY DEFINER bypasses the RLS that would
  -- otherwise scope this order to the caller's projects, so a signed-in user who learns an
  -- order UUID could mint a tax invoice — or a credit note — in another store's books.
  -- service_role (auth.uid() is null) keeps its path, and a member of the order's own
  -- project keeps theirs; everyone else is refused before a single row is written.
  if auth.uid() is not null and not public.is_project_member(v_order.project_id) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  select * into v_invoice from public.invoices
   where order_id = p_order_id and kind = 'invoice';
  if not found then
    raise exception 'INVOICE_MISSING' using errcode = 'no_data_found';
  end if;

  select id into v_existing from public.invoices where order_id = p_order_id and kind = 'credit_note';
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_refund from public.refunds where order_id = p_order_id;
  if not found then
    raise exception 'REFUND_MISSING' using errcode = 'no_data_found';
  end if;

  -- The note corrects the invoice, so it carries the invoice's own tax split and
  -- its line detail, negated — a credit note that re-derives prices from today's
  -- catalogue would correct a different document.
  v_rate := nullif((v_invoice.payload->'seller'->>'vat_rate'), '')::numeric;
  v_gross := round(coalesce(v_refund.amount, 0), 3);
  if v_rate is null then
    v_vat := 0;
    v_net := v_gross;
  else
    v_vat := round(v_gross * v_rate / (100 + v_rate), 3);
    v_net := round(v_gross - v_vat, 3);
  end if;

  -- Negative lines, so the printed note adds up on its own.
  select coalesce(jsonb_agg(jsonb_build_object(
           'name', l->>'name',
           'quantity', -((l->>'quantity')::numeric),
           'unit_price_gross', (l->>'unit_price_gross')::numeric,
           'line_gross', -((l->>'line_gross')::numeric),
           'line_net', -((l->>'line_net')::numeric),
           'line_vat', -((l->>'line_vat')::numeric),
           'addons', coalesce(l->'addons', '[]'::jsonb)
         )), '[]'::jsonb)
    into v_lines
    from jsonb_array_elements(v_invoice.payload->'lines') l;

  v_number := to_char(coalesce(v_order.business_date, v_order.created_at::date), 'YYYYMMDD')
              || '-CN' || lpad(coalesce(v_order.order_number, 0)::text, 5, '0');

  v_payload := jsonb_build_object(
    'schema', 'dokan.invoice/1',
    'kind', 'credit_note',
    'fiscal_title', v_invoice.fiscal_title,
    'corrects', jsonb_build_object(
      'invoice_id', v_invoice.id,
      'invoice_number', v_invoice.number,
      'invoice_issued_at', v_invoice.issued_at
    ),
    'reason', coalesce(p_reason, v_refund.reason),
    'invoice', jsonb_build_object(
      'number', v_number,
      'order_number', v_order.order_number,
      'business_day', coalesce(v_order.business_date, v_order.created_at::date),
      'issued_at', now(),
      'currency', (v_invoice.payload->'invoice'->>'currency'),
      'timezone', 'Asia/Bahrain'
    ),
    'seller', v_invoice.payload->'seller',
    'buyer', v_invoice.payload->'buyer',
    'lines', v_lines,
    'totals', jsonb_build_object(
      'net', -v_net,
      'vat', -v_vat,
      'gross', -v_gross,
      'refunded_method', v_refund.method,
      'prices_include_vat', v_rate is not null
    )
  );

  insert into public.invoices
    (project_id, order_id, number, fiscal_title, payload, hash, issued_at, kind, original_invoice_id, reason)
  values
    (v_invoice.project_id, p_order_id, v_number, v_invoice.fiscal_title, v_payload,
     encode(extensions.digest(v_payload::text, 'sha256'), 'hex'), now(),
     'credit_note', v_invoice.id, coalesce(p_reason, v_refund.reason))
  on conflict (order_id, kind) do nothing
  returning id into v_existing;

  if v_existing is null then
    select id into v_existing from public.invoices
     where order_id = p_order_id and kind = 'credit_note';
  end if;

  -- (The export row for this document is written by invoices_register_export_trg,
  -- so an invoice and a credit note reach the adapter queue the same way.)

  return v_existing;
end;
$function$;

-- create or replace keeps existing grants, but state them: this file must leave the
-- privilege set exactly as it found it.
revoke all on function public.issue_invoice(uuid) from public, anon;
grant execute on function public.issue_invoice(uuid) to authenticated, service_role;

revoke all on function public.issue_credit_note(uuid, text) from public, anon;
grant execute on function public.issue_credit_note(uuid, text) to authenticated, service_role;
