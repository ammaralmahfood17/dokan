-- phase36_kitchen_stations.sql — a station is a route, and the board must shrink by it
--
-- Phase 2b. What these assertions protect, in order of how expensive the bug would be:
--   1. the round key now includes the station (otherwise the bar and the grill cannot
--      both fire round 1 for the same order — the second insert collides),
--   2. the legacy `kitchen_tickets.station` text column is GONE, so no reader can keep
--      trusting a free-text field that nothing writes,
--   3. removing a station does not delete its dishes or its tickets (SET NULL, not CASCADE),
--   4. firing still returns the round's tickets, and a station still cannot be written by
--      a stranger (membership policy, no PUBLIC grant).

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(11);

SELECT ok(
  to_regclass('public.kitchen_stations') IS NOT NULL
  AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.kitchen_stations'::regclass),
  'the stations table exists and RLS is on'
);

SELECT ok(
  EXISTS (SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'products'
             AND column_name = 'kitchen_station_id')
  AND EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'kitchen_tickets'
                 AND column_name = 'station_id')
  AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_schema = 'public' AND table_name = 'kitchen_tickets'
                     AND column_name = 'station'),
  'routing lives in station_id columns, and the unused text column is gone'
);

SELECT ok(
  EXISTS (SELECT 1 FROM pg_indexes
           WHERE tablename = 'kitchen_tickets'
             AND indexname = 'kitchen_tickets_order_round_station_uq')
  AND NOT EXISTS (SELECT 1 FROM pg_indexes
                   WHERE tablename = 'kitchen_tickets'
                     AND indexname = 'kitchen_tickets_order_id_round_key'),
  'the round key is (order, round, station) and the old (order, round) key is gone'
);

SELECT ok(
  (SELECT indexdef FROM pg_indexes
    WHERE tablename = 'kitchen_tickets' AND indexname = 'kitchen_tickets_station_idx')
  LIKE '%(station_id, %',
  'the ticket station foreign key leads an index (phase7 rule)'
);

SELECT ok(
  EXISTS (SELECT 1 FROM pg_indexes
           WHERE tablename = 'products' AND indexname = 'products_kitchen_station_idx'),
  'a dish is indexed by the station that cooks it'
);

SELECT is(
  (SELECT count(*)::integer
     FROM pg_constraint
    WHERE confrelid = 'public.kitchen_stations'::regclass
      AND contype = 'f'
      AND confdeltype = 'n'),
  2,
  'dropping a station nulls the route; it never deletes dishes or tickets'
);

SELECT is(
  pg_get_function_result('public.fire_kitchen_ticket(uuid,text)'::regprocedure),
  'uuid[]',
  'firing returns the round''s tickets, not one'
);

SELECT ok(
  (SELECT bool_and(prosecdef AND proconfig IS NOT NULL)
     FROM pg_proc
    WHERE proname = 'fire_kitchen_ticket'),
  'firing is SECURITY DEFINER with a pinned search_path'
);

SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, '{}'::aclitem[])) a
     WHERE p.proname = 'fire_kitchen_ticket'
       AND a.grantee = 0
  ),
  'firing carries no PUBLIC EXECUTE'
);

SELECT ok(
  has_function_privilege('authenticated', 'public.fire_kitchen_ticket(uuid,text)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.fire_kitchen_ticket(uuid,text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.fire_kitchen_ticket(uuid,text)', 'EXECUTE'),
  'firing is granted to signed-in staff and the service role, never to anon'
);

SELECT ok(
  has_table_privilege('authenticated', 'public.kitchen_stations', 'SELECT')
  AND NOT has_table_privilege('anon', 'public.kitchen_stations', 'SELECT')
  AND EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'kitchen_stations'
       AND qual LIKE '%is_project_member%'
  ),
  'stations are readable and writable by project members only'
);

SELECT * FROM finish();
ROLLBACK;
