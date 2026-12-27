-- ============================================================================
-- The payment ledger is written by the server, not by whoever holds a session
-- 2026-12-27 (audit bug-audit-2026-12-27.md §1)
-- ============================================================================
-- Before this migration `order_payments` was INSERT-able by any authenticated user who
-- was a member of the project, straight through PostgREST:
--
--   * `amount` only had to be > 0, so 0.001 counted as "paid" for a 12.000 order;
--   * `created_at` was caller-supplied, so a row could be back-dated into last week's
--     Z-report;
--   * `created_by` was caller-supplied, so the entry could be attributed to the owner;
--   * and `project_id` was caller-supplied, so a member of store A could file a payment
--     against an order of store B (the policy only checked membership of the row's own
--     project_id, never that the order belonged to it).
--
-- The app never inserts into this table: every paid path goes through
-- `mark_order_paid` / `settle_order_payments` (SECURITY DEFINER, service role). So the
-- write privilege is redundant surface, and this migration removes it. What remains is a
-- trigger that keeps the ledger honest even for the RPC path and for any future grant:
-- the server's clock, the server's actor, and a project_id that must match the order.
--
-- Deliberately NOT in this migration (needs its own review, tracked in the audit):
--   * capping the sum of a settlement at the order's outstanding balance — a wrong cap
--     blocks a sale, which is worse than the forgery it prevents, and the forgery path
--     is closed by the revoke below;
--   * `issue_invoice` / `issue_credit_note` tenant checks — those are called from the
--     guest-facing receipt page, so the guard has to distinguish a member, the guest who
--     owns the order, and service_role before it can be tightened safely.
-- ============================================================================

-- ---------------------------------------------------------------- 1. no direct writes
drop policy if exists order_payments_member_insert on public.order_payments;
revoke insert on public.order_payments from authenticated;
revoke all on public.order_payments from anon;

comment on table public.order_payments is
  'Append-only payment ledger. INSERT is service-role only (revoked from authenticated '
  '2026-12-27): every row arrives through mark_order_paid / settle_order_payments, and '
  'enforce_order_payment_integrity() stamps the clock, the actor and the project.';

-- ---------------------------------------------------------------- 2. honest rows only
create or replace function public.enforce_order_payment_integrity()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_project uuid;
begin
  select o.project_id into v_project from public.orders o where o.id = new.order_id;
  if v_project is null then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  -- The order decides the tenant. A caller cannot file a payment into another store's
  -- books by supplying its own project_id (the old policy's exact hole).
  new.project_id := v_project;

  -- Keep the clock and the actor: a back-dated or mis-attributed row is a falsified
  -- report, and both columns were caller-controlled until now.
  new.created_at := now();
  if auth.uid() is not null then
    new.created_by := auth.uid();
  end if;

  return new;
end;
$function$;

-- A trigger function needs no EXECUTE of its own, and `create function` hands PUBLIC the
-- entry by default — which phase12's "only the audited pre-auth read is PUBLIC" assertion
-- (correctly) refuses.
revoke all on function public.enforce_order_payment_integrity() from public, anon, authenticated;

drop trigger if exists order_payments_integrity on public.order_payments;
create trigger order_payments_integrity
  before insert on public.order_payments
  for each row execute function public.enforce_order_payment_integrity();
