-- ============================================================================
-- Close a table session: unpaid money is a reason to force, not a silent loss
-- 2026-10-29
-- ============================================================================
-- table_board() aggregates only OPEN sessions (`LEFT JOIN ... s.closed_at IS NULL`),
-- so a close with a non-zero unpaid balance removes that money from every surface
-- (floor summary, list, drawer) the moment the session closes. The old guard only
-- counted ACTIVE orders (pending/preparing/ready), so a table whose last order was
-- already delivered but unpaid could be closed with no warning.
--
-- This mirrors the active-orders guard: an unpaid balance (delivered or not) now
-- also requires a forced close with a reason. The UI was changed in the same batch
-- to send force + reason and to surface the amount, so the database stays the
-- authoritative rule rather than the drawer inventing a softer one.

CREATE OR REPLACE FUNCTION public.close_table_session(
  p_session_id uuid,
  p_reason text DEFAULT NULL,
  p_force boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session public.table_sessions%ROWTYPE;
  v_active integer;
  v_unpaid numeric;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
BEGIN
  SELECT * INTO v_session FROM public.table_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SESSION_NOT_FOUND' USING ERRCODE = 'no_data_found';
  END IF;
  IF NOT public.is_project_member(v_session.project_id) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_session.closed_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'id', v_session.id, 'closed_at', v_session.closed_at,
      'closed_by', v_session.closed_by, 'already_closed', true,
      'closed_automatically', v_session.closed_automatically
    );
  END IF;

  SELECT count(*) INTO v_active
    FROM public.orders
   WHERE session_id = p_session_id
     AND status IN ('pending', 'preparing', 'ready')
     AND service_type IS NULL;

  SELECT coalesce(sum(total_amount), 0) INTO v_unpaid
    FROM public.orders
   WHERE session_id = p_session_id
     AND status <> 'cancelled'
     AND paid_at IS NULL
     AND service_type IS NULL;

  IF (v_active > 0 OR v_unpaid > 0) AND NOT p_force THEN
    RAISE EXCEPTION 'TABLE_HAS_OPEN_ITEMS:%', v_active USING ERRCODE = 'check_violation';
  END IF;
  IF (v_active > 0 OR v_unpaid > 0) AND v_reason IS NULL THEN
    RAISE EXCEPTION 'REASON_REQUIRED' USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.table_sessions
     SET closed_at = now(),
         closed_by = auth.uid(),
         closed_automatically = false,
         close_reason = v_reason
   WHERE id = p_session_id
   RETURNING * INTO v_session;

  RETURN jsonb_build_object(
    'id', v_session.id, 'closed_at', v_session.closed_at, 'closed_by', v_session.closed_by,
    'active_orders', v_active, 'unpaid_amount', v_unpaid,
    'already_closed', false, 'closed_automatically', false
  );
END $$;

REVOKE ALL ON FUNCTION public.close_table_session(uuid, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.close_table_session(uuid, text, boolean) TO authenticated;
