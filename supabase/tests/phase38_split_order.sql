-- phase38_split_order.sql — a split is a new check, not a payment trick
--
-- Phase 4b. What these assertions protect:
--   1. the split is ONE granted transaction, definer with a pinned search_path,
--   2. it is not anon-callable (it moves money between two bills),
--   3. it never writes `order_number` (the trigger that protects it stays the only owner).

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(4);

SELECT ok(
  EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'split_order'),
  'split_order exists'
);

SELECT ok(
  (SELECT bool_and(prosecdef AND proconfig IS NOT NULL)
     FROM pg_proc WHERE proname = 'split_order'),
  'it is SECURITY DEFINER with a pinned search_path'
);

SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, '{}'::aclitem[])) a
     WHERE p.proname = 'split_order' AND a.grantee = 0
  )
  AND NOT has_function_privilege('anon', 'public.split_order(uuid,jsonb,uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.split_order(uuid,jsonb,uuid)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.split_order(uuid,jsonb,uuid)', 'EXECUTE'),
  'signed-in staff and the service role may split; anon may not'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'split_order') LIKE '%next_order_number%'
  AND (SELECT prosrc FROM pg_proc WHERE proname = 'split_order') NOT LIKE '%set order_number%',
  'the new check takes a daily number from the one function that hands them out'
);

SELECT * FROM finish();
ROLLBACK;
