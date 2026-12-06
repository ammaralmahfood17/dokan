-- ============================================================================
-- resolve_table_by_token also returns the table's slug
-- 2026-12-06 (audit F4 — order placement latency)
-- ============================================================================
-- WHY. `POST /api/public/order` resolved the scan token, then made a SECOND
-- round trip to `public.tables` only to compare the slug in the URL against the
-- resolved row. The resolver already joins that row, so returning `slug` removes
-- one ~200 ms barrier from every order placed from Bahrain.
--
-- ADDITIVE AND BACKWARD COMPATIBLE. jsonb gains a key; the current route ignores
-- unknown keys until the matching code ships, so this migration is applied BEFORE
-- the deploy and a rollback of the code alone stays correct.
--
-- The security properties are unchanged: anon still cannot read `tables.qrcode`,
-- the comparison still happens inside the SECURITY DEFINER function, and the
-- result still never includes the token itself.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.resolve_table_by_token(
  p_project_slug text,
  p_table_token  text
) RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT jsonb_build_object('id', t.id, 'number', t.number, 'slug', t.slug)
    FROM public.tables t
    JOIN public.projects p ON p.id = t.project_id
   WHERE p.slug = p_project_slug
     AND p.is_active
     AND p.subscription_expires_at > now()   -- fail closed: no expiry = no ordering
     AND t.is_active
     AND t.qrcode = p_table_token
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.resolve_table_by_token(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_table_by_token(text, text)
  TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.resolve_table_by_token(text, text) IS
  'Public-menu resolver: (project slug, per-table scan token) -> table id, number and slug. 128-bit token, never exposes tables.qrcode to anon. Audit 2026-10-05; slug added 2026-12-06 (F4).';

-- Same assertion as 20261006090000: a mutable search_path on a function anon can
-- execute is a privilege-escalation primitive, and CREATE OR REPLACE can silently
-- drop it if someone re-types the body.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname = 'resolve_table_by_token'
       AND p.prosecdef
       AND p.proconfig IS NULL
  ) THEN
    RAISE EXCEPTION 'security assertion failed: resolve_table_by_token has no pinned search_path';
  END IF;
END $$;
