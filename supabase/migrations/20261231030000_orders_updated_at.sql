-- Kitchen board freshness (audit 2026-12-31): use-kitchen-orders.ts and kitchen-client.tsx
-- read `orders.updated_at` to merge realtime vs poll snapshots and to render the «آخر مزامنة»
-- age — but no migration ever added the column, so both silently degenerate (the merge always
-- kept the local row; the age indicator never rendered). Add the column and attach the trigger
-- that already exists (update_updated_at() sets NEW.updated_at = now()).
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TRIGGER orders_set_updated_at BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
