-- 20261230170000_credit_note_role_gate.sql
--
-- Audit #6 (2026-12-30): `issue_credit_note` is the fiscal document that corrects an
-- invoice. Its only guard was `is_project_member` (any staff), while the refund it
-- documents — `cancel_and_refund_order` — requires owner/manager, and only that
-- function writes `refunds`. So a plain 'staff' member could mint the credit note for
-- a refund they could not approve (a privilege mismatch, not an exploit: they still
-- cannot create the refund).
--
-- Now: membership AND has_project_role(..., array['owner','manager']), the same pair
-- as the refund path. service_role (auth.uid() null) is unaffected; the trigger
-- `refunds_issue_credit_note_trg` runs with the caller's uid and the caller is
-- already the owner/manager who refunded.
--
-- Body copied from the LIVE function (2026-12-30); signature and grants unchanged.

CREATE OR REPLACE FUNCTION public.issue_credit_note(p_order_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

  -- 2026-12-30 (audit #6): a credit note is the fiscal document that corrects an
  -- invoice, and the refund behind it already needs owner/manager
  -- (cancel_and_refund_order). The note carried only the membership guard, so a
  -- plain 'staff' member could mint it for a refund someone else approved.
  -- Same role pair as the refund path; service_role (auth.uid() null) is unaffected.
  if auth.uid() is not null
     and not public.has_project_role(v_order.project_id, array['owner','manager']) then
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

revoke all on function public.issue_credit_note(uuid, text) from public, anon;
grant execute on function public.issue_credit_note(uuid, text) to authenticated, service_role;
