-- ============================================================================
-- SEC-02 (plan v2, 2026-12-31 · D3: executed) — a trigger function had EXECUTE for
-- authenticated through PostgREST (PGRST202 hid it: it returns `trigger`), i.e. a
-- SECURITY DEFINER surface nobody needed. Triggers fire as the table owner, so the
-- grant is pure surplus: revoke it and the trigger keeps working.
-- ============================================================================

REVOKE EXECUTE ON FUNCTION public.set_order_business_date() FROM PUBLIC, anon, authenticated;

-- service_role keeps it (it may re-run the function in admin tooling), postgres owns it.
