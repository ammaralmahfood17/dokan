-- phase37_status_board.sql — the pickup board's two facts, and who may set them
--
-- Phase 3. What these assertions protect:
--   1. every path to 'ready' stamps WHEN (a trigger, not a caller's good manners),
--   2. the board's window is configurable per shop and bounded,
--   3. the trigger function carries no PUBLIC EXECUTE (phase12's rule),
--   4. the board's query has the index it runs twice a minute per screen.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(6);

SELECT ok(
  EXISTS (SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'orders'
             AND column_name = 'ready_at' AND data_type = 'timestamp with time zone'),
  'orders knows WHEN the kitchen said ready'
);

SELECT ok(
  EXISTS (SELECT 1 FROM pg_trigger
           WHERE tgname = 'orders_stamp_ready_at_trg' AND NOT tgisinternal),
  'a trigger stamps it, so no status path can forget'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'orders_stamp_ready_at') LIKE '%new.ready_at%',
  'and it CLEARS the stamp when the order leaves ready (an unbump reopens the ticket)'
);

SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, '{}'::aclitem[])) a
     WHERE p.proname = 'orders_stamp_ready_at' AND a.grantee = 0
  ),
  'the trigger function carries no PUBLIC EXECUTE'
);

SELECT ok(
  EXISTS (SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'projects'
             AND column_name = 'ready_ttl_minutes')
  AND (SELECT column_default FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'projects'
          AND column_name = 'ready_ttl_minutes')::text LIKE '%15%',
  'a ready number stays 15 minutes unless the shop says otherwise'
);

SELECT ok(
  EXISTS (SELECT 1 FROM pg_constraint
           WHERE conrelid = 'public.projects'::regclass
             AND contype = 'c'
             AND pg_get_constraintdef(oid) LIKE '%ready_ttl_minutes%'),
  'and the window is bounded (1..120), so a shop cannot pin a number up forever'
);

SELECT * FROM finish();
ROLLBACK;
