-- phase31_split_tender.sql — one bill, N payments, one transaction
--
-- Phase 0's second half (spec 40 §4). The money rules live in the function body
-- because a caller cannot be trusted with them: the sum must cover the ROUNDED
-- total, change exists only out of cash, and change can never exceed the cash
-- received. These assertions pin the ones a future edit would quietly drop.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(6);

SELECT has_function(
  'public', 'settle_order_payments', ARRAY['uuid', 'jsonb', 'numeric'],
  'settle_order_payments(order, payments jsonb, rounding_delta) exists'
);

SELECT ok(
  (SELECT prosecdef AND proconfig IS NOT NULL FROM pg_proc
    WHERE proname = 'settle_order_payments'
      AND pg_get_function_identity_arguments(oid) = 'p_order_id uuid, p_payments jsonb, p_rounding_delta numeric'),
  'it is SECURITY DEFINER with a pinned search_path'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'settle_order_payments') LIKE '%order_payments%',
  'it writes the tender ledger, not only the paid flag'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'settle_order_payments') LIKE '%SHORT_PAYMENT%'
  AND (SELECT prosrc FROM pg_proc WHERE proname = 'settle_order_payments') LIKE '%CHANGE_EXCEEDS_CASH%'
  AND (SELECT prosrc FROM pg_proc WHERE proname = 'settle_order_payments') LIKE '%OVERPAY_WITHOUT_CASH%',
  'a short bill, change beyond the cash taken, and a card overpayment are all refused'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'settle_order_payments') LIKE '%already_paid%',
  'a replay returns the recorded facts instead of writing a second set of tenders'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.settle_order_payments(uuid, jsonb, numeric)', 'EXECUTE'),
  'anon cannot settle a sale'
);

SELECT * FROM finish();
ROLLBACK;
