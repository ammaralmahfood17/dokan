-- ============================================================================
-- Platform suspension is separate from the merchant's open/close switch
-- 2026-12-08
-- ============================================================================
-- `is_active` does two jobs today:
--   1. the merchant's own "open / closed" switch (settings screen), and
--   2. the super-admin's enforcement flag (deactivate = abuse / non-payment).
--
-- Because `authenticated` holds UPDATE(is_active) — the settings screen needs
-- it — a deactivated merchant could simply PATCH is_active back to true and
-- keep selling. Verified: the dashboard stays reachable (getCurrentProject
-- gates on deleted_at + subscription_expires_at, not is_active), so the flip
-- is one click away.
--
-- Fix: a second, service-role-only timestamp. `suspended_at` cuts the store
-- (public menu, ordering, POS, cancel) and the dashboard. `is_active` stays
-- the merchant's switch. Renewal clears it.
-- ============================================================================

alter table public.projects
  add column if not exists suspended_at timestamptz;

-- No GRANT: the column is written only by SECURITY DEFINER admin functions.
-- (No COMMENT ON COLUMN here: on this project's production PostgREST event
-- trigger it blocks the migration; the header documents the contract.)

-- ── availability: the one function every public/POS path reads ──────────────
create or replace function public.is_project_publicly_available(p_slug text)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_is_active boolean;
  v_expires timestamptz;
  v_suspended timestamptz;
begin
  select is_active, subscription_expires_at, suspended_at
    into v_is_active, v_expires, v_suspended
    from public.projects
   where slug = p_slug;

  -- Unknown slug → false. Inactive, suspended, or no expiry → false.
  return coalesce(v_is_active, false)
     and v_expires is not null
     and v_expires > now()
     and v_suspended is null;
end;
$$;

-- ── deactivate: stamp the suspension as well as closing the store ───────────
create or replace function public.super_admin_deactivate_project(p_project_id uuid, p_caller_user_id uuid default null::uuid)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
    v_caller uuid;
    v_updated int;
begin
    v_caller := auth.uid();
    if v_caller is null and auth.role() = 'service_role' then
      v_caller := p_caller_user_id;
    end if;
    if v_caller is null then
        raise exception 'not authenticated' using errcode = '42501';
    end if;

    if not exists (
        select 1 from public.super_admins sa
        where sa.user_id = v_caller
    ) then
        raise exception 'super admin only' using errcode = '42501';
    end if;

    update public.projects
    set is_active = false,
        suspended_at = now()
    where id = p_project_id;

    get diagnostics v_updated = row_count;
    if v_updated = 0 then
        raise exception 'project not found' using errcode = 'P0002';
    end if;

    return true;
end;
$function$;

-- ── renewal lifts the suspension (the merchant paid) ────────────────────────
create or replace function public.renew_subscription(p_project_id uuid, p_days integer default 30, p_caller_user_id uuid default null::uuid)
 returns timestamp with time zone
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_caller uuid;
  v_new_expiry timestamptz;
begin
  v_caller := auth.uid();
  if v_caller is null and auth.role() = 'service_role' then
    v_caller := p_caller_user_id;
  end if;
  if v_caller is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.super_admins sa
    where sa.user_id = v_caller
  ) then
    raise exception 'super admin only' using errcode = '42501';
  end if;

  update public.projects
  set subscription_expires_at =
        greatest(coalesce(subscription_expires_at, now()), now()) + (p_days || ' days')::interval,
      is_active = true,
      deleted_at = null,
      suspended_at = null
  where id = p_project_id
  returning subscription_expires_at into v_new_expiry;

  if v_new_expiry is null then
    raise exception 'project not found' using errcode = 'P0002';
  end if;

  return v_new_expiry;
end;
$function$;

create or replace function public.record_payment_and_renew(
  p_project_id uuid,
  p_amount numeric,
  p_method text,
  p_receipt text default null::text,
  p_notes text default null::text,
  p_days integer default 30,
  p_caller_id uuid default null::uuid,
  p_client_request_id uuid default null::uuid
)
 returns timestamp with time zone
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_caller      uuid;
  v_expiry      timestamptz;
  v_project_name text;
  v_project_slug text;
begin
  v_caller := coalesce(p_caller_id, auth.uid());
  if v_caller is null or auth.role() <> 'service_role' then
    raise exception 'forbidden: service_role only' using errcode = '42501';
  end if;

  select name, slug
    into v_project_name, v_project_slug
    from public.projects
   where id = p_project_id
   for update;

  if v_project_name is null then
    raise exception 'project not found' using errcode = 'P0002';
  end if;

  if p_client_request_id is not null
     and exists (
       select 1 from public.subscription_payments
        where project_id = p_project_id
          and client_request_id = p_client_request_id
     ) then
    select subscription_expires_at into v_expiry
      from public.projects
     where id = p_project_id;
    return v_expiry;
  end if;

  insert into public.subscription_payments (
    project_id,
    project_name_snapshot,
    project_slug_snapshot,
    amount,
    currency,
    method,
    receipt,
    recorded_by,
    notes,
    client_request_id
  ) values (
    p_project_id,
    v_project_name,
    v_project_slug,
    p_amount,
    'BHD',
    p_method,
    p_receipt,
    v_caller,
    p_notes,
    p_client_request_id
  );

  update public.projects
     set subscription_expires_at = greatest(coalesce(subscription_expires_at, now()), now())
                                     + make_interval(days => p_days),
         is_active = true,
         deleted_at = null,
         suspended_at = null
   where id = p_project_id
   returning subscription_expires_at into v_expiry;

  return v_expiry;
end
$function$;

-- ── staff identity is immutable outside the owner ───────────────────────────
-- The RLS policy `staff_update_own_or_owner` checks only user_id/project_id
-- AFTER the update, so a member can keep user_id = auth.uid() while changing
-- `role` (or move the row to another project). Today that is blocked only by
-- the narrow column grant (notify_push, notify_telegram) — one future GRANT
-- away from a role-escalation / cross-tenant hole. Pin it in the table.
create or replace function public.staff_member_identity_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  -- Moving a membership between tenants is never a client operation.
  if (new.user_id is distinct from old.user_id or new.project_id is distinct from old.project_id)
     and auth.role() <> 'service_role' then
    raise exception 'STAFF_TENANT_IMMUTABLE' using errcode = '42501';
  end if;

  -- Role changes are an owner action (service role may administer).
  if new.role is distinct from old.role
     and not (public.is_project_owner(old.project_id) or auth.role() = 'service_role') then
    raise exception 'STAFF_ROLE_OWNER_ONLY' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.staff_member_identity_guard() from public, anon, authenticated;

drop trigger if exists staff_member_identity_guard on public.staff_members;
create trigger staff_member_identity_guard
  before update on public.staff_members
  for each row execute function public.staff_member_identity_guard();
