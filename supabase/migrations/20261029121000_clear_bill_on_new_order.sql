-- ============================================================================
-- A new order clears «بانتظار الفاتورة»
-- 2026-10-29
-- ============================================================================
-- bill_requested_at was set once (the service_requests trigger only ever SETS it,
-- `AND bill_requested_at IS NULL`) and had no reset path, so a table that asked
-- for the bill and then ordered again stayed «بانتظار الفاتورة» for the rest of
-- the session. A customer ordering more is clearly still dining, so the new
-- consumption order that (re)attaches the session also clears the flag.

CREATE OR REPLACE FUNCTION public.attach_order_session()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.session_id IS NULL AND NEW.table_id IS NOT NULL AND NEW.service_type IS NULL THEN
    NEW.session_id := public.ensure_table_session(NEW.project_id, NEW.table_id, NEW.created_at);
    UPDATE public.table_sessions
       SET bill_requested_at = NULL
     WHERE id = NEW.session_id
       AND bill_requested_at IS NOT NULL;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS orders_attach_session_trg ON public.orders;
CREATE TRIGGER orders_attach_session_trg
  BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.attach_order_session();
