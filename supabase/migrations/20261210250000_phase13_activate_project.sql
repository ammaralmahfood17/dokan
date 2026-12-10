-- ============================================================================
-- Phase 13 — reactivating a suspended store (audit finding, 2026-12-10)
-- ============================================================================
-- MEASURED GAP. `super_admin_deactivate_project` sets `is_active = false` AND
-- `suspended_at = now()`. Nothing could undo it: there is no activate RPC, no route
-- and no button, so the only recovery was a hand-written UPDATE. That UPDATE also
-- forgot `suspended_at`, which is what the storefront gate reads — so a store the
-- support team "restored" kept answering «أُغلق من إدارة دكان» for every customer
-- (found by the e2e audit: E4 impersonates an owner right after E3's restore and
-- landed on the closed-store screen).
--
-- This is the mirror image of the deactivate function, with the same authorisation
-- shape: super admins only, `auth.uid()` first and `p_caller_user_id` only under
-- service_role (the admin client carries no `sub`).
--
-- Grants: service_role only, exactly like the deactivate/archive siblings — the
-- route is the only caller and it re-checks the caller before it gets here.
-- ============================================================================

create or replace function public.super_admin_activate_project(
  p_project_id uuid,
  p_caller_user_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_caller  uuid;
  v_updated int;
begin
  v_caller := auth.uid();
  if v_caller is null and auth.role() = 'service_role' then
    v_caller := p_caller_user_id;
  end if;
  if v_caller is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  if not exists (select 1 from public.super_admins sa where sa.user_id = v_caller) then
    raise exception 'super admin only' using errcode = '42501';
  end if;

  update public.projects
     set is_active = true,
         -- Both halves of the suspension, together: clearing one and leaving the
         -- other is the bug this function exists to prevent.
         suspended_at = null
   where id = p_project_id;

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception 'project not found' using errcode = 'P0002';
  end if;

  return true;
end;
$function$;

revoke all on function public.super_admin_activate_project(uuid, uuid) from public, anon, authenticated;
grant execute on function public.super_admin_activate_project(uuid, uuid) to service_role;
