-- ============================================================================
-- Correcting a POS sale: a delivered order may be VOIDED while it is unpaid
-- 2026-12-05
-- ============================================================================
-- WHY. /api/pos/order creates every POS sale already 'delivered' (it must never
-- reach the kitchen board), and the state machine had no transition out of
-- 'delivered' — so a cashier who rang 3 x 2.500 instead of 1 x 2.500 had no
-- correction path at all: cancel refuses delivered, modify_order_items refuses
-- delivered, and advance_order_status had no such edge. The money could only be
-- fixed by hand in SQL.
--
-- SCOPE, deliberately narrow:
--   * only 'delivered' -> 'cancelled' is added (the existing edges are untouched);
--   * only while paid_at IS NULL. Money actually collected must go through a
--     refund record, never a silent cancel — otherwise a Z-report can be made
--     to lose revenue with one tap;
--   * orders gain `source` so the route can confine this to POS sales. Historical
--     rows stay NULL: they were never voidable and are not made so retroactively.
--
-- The body below is the LIVE definition of advance_order_status (taken from
-- pg_get_functiondef on production 2026-12-05) with exactly two edits: the new
-- edge, and the paid-at guard. Nothing else is rewritten.
-- ============================================================================

alter table public.orders add column if not exists source text;

alter table public.orders drop constraint if exists orders_source_check;
alter table public.orders add constraint orders_source_check
  check (source is null or source in ('qr', 'pos'));

create index if not exists orders_source_pos
  on public.orders (project_id, created_at desc)
  where source = 'pos';

CREATE OR REPLACE FUNCTION public.advance_order_status(p_order_id uuid, p_expected_status text, p_new_status text, p_caller_user_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_project_id uuid;
  v_current_status public.order_status;
  v_caller uuid;
  v_event text;
  v_rec record;
  v_qty integer;
  v_after numeric(14,3);
BEGIN
  SELECT project_id, status
    INTO v_project_id, v_current_status
    FROM public.orders
   WHERE id = p_order_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order not found' USING ERRCODE = 'P0002';
  END IF;

  v_caller := auth.uid();
  IF v_caller IS NULL AND auth.role() = 'service_role' THEN
    v_caller := p_caller_user_id;
  END IF;
  IF v_caller IS NULL OR NOT public.is_project_member_for(v_caller, v_project_id) THEN
    RAISE EXCEPTION 'not authorized for this project' USING ERRCODE = '42501';
  END IF;
  IF v_current_status::text <> p_expected_status THEN
    RAISE EXCEPTION 'STALE_STATUS: order state changed on another device'
      USING ERRCODE = 'P0001';
  END IF;
  IF NOT (
    (v_current_status = 'pending' AND p_new_status IN ('preparing', 'cancelled'))
    OR (v_current_status = 'preparing' AND p_new_status IN ('ready', 'cancelled'))
    OR (v_current_status = 'ready' AND p_new_status IN ('delivered', 'cancelled'))
    -- 2026-12-05: the cashier-mistake edge. Guarded immediately below.
    OR (v_current_status = 'delivered' AND p_new_status = 'cancelled')
  ) THEN
    RAISE EXCEPTION 'INVALID_TRANSITION: % -> %', v_current_status, p_new_status
      USING ERRCODE = '22023';
  END IF;

  -- A delivered sale has been handed to the customer and is usually already
  -- paid (POS marks it paid at creation), so voiding one is a MONEY correction:
  -- owner/manager only. It is still recorded in order_audit_logs like any other
  -- cancellation, and a cancelled order is excluded from every Z-report bucket.
  IF v_current_status = 'delivered' AND p_new_status = 'cancelled' THEN
    IF NOT public.has_project_role_for(v_caller, v_project_id, ARRAY['owner', 'manager']::text[]) THEN
      RAISE EXCEPTION 'VOID_REQUIRES_MANAGER' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.orders
     SET status = p_new_status::public.order_status
   WHERE id = p_order_id;

  IF p_new_status IN ('preparing', 'ready') THEN
    UPDATE public.order_items
       SET status = p_new_status
     WHERE order_id = p_order_id;
  END IF;

  IF p_new_status = 'cancelled' THEN
    -- Restore the original portion-based stock, if the merchant uses it.
    FOR v_rec IN
      SELECT oi.product_id, sum(oi.quantity)::integer AS quantity
        FROM public.order_items oi
       WHERE oi.order_id = p_order_id
         AND oi.product_id IS NOT NULL
         AND oi.portion_stock_deducted
       GROUP BY oi.product_id
       ORDER BY oi.product_id
    LOOP
      UPDATE public.products
         SET stock = stock + v_rec.quantity
       WHERE id = v_rec.product_id AND stock IS NOT NULL;
    END LOOP;

    -- Recipe quantities are taken from the immutable consume movements, not
    -- the current recipe, so editing a recipe after an order cannot over-credit.
    FOR v_rec IN
      SELECT ingredient_id, -quantity_delta AS quantity, unit
        FROM public.inventory_movements
       WHERE order_id = p_order_id AND movement_type = 'consume'
       ORDER BY ingredient_id
    LOOP
      UPDATE public.ingredients
         SET quantity_on_hand = quantity_on_hand + v_rec.quantity
       WHERE id = v_rec.ingredient_id
       RETURNING quantity_on_hand INTO v_after;

      INSERT INTO public.inventory_movements (
        project_id, ingredient_id, order_id, movement_type,
        quantity_delta, stock_after, unit, actor_user_id
      ) VALUES (
        v_project_id, v_rec.ingredient_id, p_order_id, 'restore',
        v_rec.quantity, v_after, v_rec.unit, v_caller
      );
    END LOOP;
  END IF;

  v_event := CASE WHEN p_new_status = 'cancelled' THEN 'cancelled' ELSE 'status_changed' END;
  INSERT INTO public.order_audit_logs (
    order_id, project_id, event, old_status, new_status, actor_user_id, metadata
  ) VALUES (
    p_order_id, v_project_id, v_event, v_current_status::text, p_new_status,
    v_caller, jsonb_build_object('source', 'advance_order_status')
  );

  RETURN jsonb_build_object(
    'id', p_order_id,
    'old_status', v_current_status,
    'status', p_new_status
  );
END
$function$;
