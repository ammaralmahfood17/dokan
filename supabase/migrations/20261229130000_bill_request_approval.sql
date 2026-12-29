-- The shop accepts a bill request before the customer sees anything.
--
-- «طلب الموظف» and «طلب الفاتورة» both land in `service_requests` and both ring
-- the staff. The difference the owner asked for: a BILL is a question, and the
-- answer is the shop's. Until someone accepts it, the customer's table menu shows
-- «بانتظار الموافقة» and the bill itself is not served — /api/public/service-request-status
-- returns `approved: false` with no lines and no total. Acceptance is one fact,
-- who accepted and when, so it lives on the request row.
--
-- No money is touched here: collecting stays where it is (table_sessions /
-- mark_order_paid), this file only records the decision to show the bill.
--
-- Idempotent on purpose: it is safe to run twice, by the applier or by hand.

alter table public.service_requests
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references auth.users(id) on delete set null;

-- Phase7 asserts every foreign key in `public` has an index whose FIRST column
-- is that key; `approved_by` is new, so it gets one in the same migration.
create index if not exists service_requests_approved_by_idx
  on public.service_requests (approved_by);
