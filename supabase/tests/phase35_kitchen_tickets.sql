-- phase35_kitchen_tickets.sql — the prep record must be append-only and unrewritable
--
-- Phase 2. What these assertions protect, in order of how expensive the bug would be:
--   1. two cooks firing one order do not print the dishes twice (unique live line),
--   2. a round is a round: (order, round) is unique,
--   3. no client can write the kitchen log — every mutation is a checked RPC,
--   4. the void keeps its reason, and the money path stays in modify_order_items.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(8);

SELECT ok(
  to_regclass('public.kitchen_tickets') IS NOT NULL
  AND to_regclass('public.kitchen_ticket_items') IS NOT NULL,
  'tickets and their lines exist'
);

SELECT ok(
  EXISTS (SELECT 1 FROM pg_indexes
           WHERE tablename = 'kitchen_tickets' AND indexname = 'kitchen_tickets_order_round_station_uq'),
  'one round number per order AND station (phase 2b added the station to the key)'
);

SELECT ok(
  EXISTS (SELECT 1 FROM pg_indexes
           WHERE tablename = 'kitchen_ticket_items' AND indexname = 'kitchen_ticket_items_live_line_uq'),
  'an order line sits on at most one live ticket line'
);

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.kitchen_tickets'::regclass)
  AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.kitchen_ticket_items'::regclass),
  'RLS is on for both tables'
);

SELECT ok(
  has_table_privilege('authenticated', 'public.kitchen_tickets', 'SELECT')
  AND has_table_privilege('authenticated', 'public.kitchen_ticket_items', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.kitchen_tickets', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.kitchen_ticket_items', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.kitchen_ticket_items', 'UPDATE')
  AND NOT has_table_privilege('authenticated', 'public.kitchen_ticket_items', 'DELETE'),
  'the board is readable and the log is not writable by clients'
);

SELECT ok(
  (SELECT bool_and(prosecdef AND proconfig IS NOT NULL)
     FROM pg_proc
    WHERE proname IN ('fire_kitchen_ticket', 'bump_kitchen_ticket_item',
                      'unbump_kitchen_ticket_item', 'void_kitchen_ticket_item')),
  'every kitchen mutation is SECURITY DEFINER with a pinned search_path'
);

SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, '{}'::aclitem[])) a
     WHERE p.proname IN ('fire_kitchen_ticket', 'bump_kitchen_ticket_item',
                         'unbump_kitchen_ticket_item', 'void_kitchen_ticket_item',
                         'close_tickets_on_order_cancel')
       AND a.grantee = 0
  ),
  'no kitchen function carries a PUBLIC EXECUTE'
);

SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE proname = 'void_kitchen_ticket_item') LIKE '%modify_order_items%'
  AND (SELECT prosrc FROM pg_proc WHERE proname = 'void_kitchen_ticket_item') LIKE '%void_reason%',
  'a void keeps its reason and hands pricing to the one function that owns it'
);

SELECT * FROM finish();
ROLLBACK;
