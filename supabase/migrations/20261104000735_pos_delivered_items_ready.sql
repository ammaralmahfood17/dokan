-- ============================================================================
-- POS orders are created directly as 'delivered' (they must not reach the
-- kitchen board). A delivered order's items normally sit at 'ready'
-- (advance_order_status leaves them there on delivery), but
-- create_order_transactional inserts items with the column default 'pending',
-- so a delivered POS order carried 'pending' items. This BEFORE INSERT trigger
-- restores the invariant on the create path: an item inserted under an order
-- that is ALREADY 'delivered' is recorded 'ready'.
--
-- Chosen as a trigger (not a redefinition of create_order_transactional)
-- because that RPC has been patched by several later migrations; a rewrite
-- risks silently dropping those fixes, while a trigger covers every writer
-- and cannot be forgotten by a new call site.
--
-- Idempotent: create or replace + drop trigger if exists, so a replay on a
-- branch that already carries it does not fail.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.order_items_ready_on_delivered()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF NEW.status = 'pending' AND EXISTS (
    SELECT 1 FROM public.orders WHERE id = NEW.order_id AND status = 'delivered'
  ) THEN
    NEW.status := 'ready';
  END IF;
  RETURN NEW;
END;
$function$;

-- Trigger functions must never be callable as RPC endpoints (phase12 #7):
-- PostgreSQL grants EXECUTE to PUBLIC by default.
REVOKE ALL ON FUNCTION public.order_items_ready_on_delivered() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.order_items_ready_on_delivered() TO service_role;

DROP TRIGGER IF EXISTS trg_order_items_ready_on_delivered ON public.order_items;
CREATE TRIGGER trg_order_items_ready_on_delivered
  BEFORE INSERT ON public.order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.order_items_ready_on_delivered();
