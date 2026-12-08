-- phase28_platform_suspension.sql — the platform kill switch is durable
--
-- `is_active` is the merchant's open/close switch and `authenticated` may
-- UPDATE it (the settings screen writes it). Reusing it as the super-admin
-- suspension flag meant a deactivated merchant could flip it back and keep
-- selling. The suspension now lives in `projects.suspended_at`, which no
-- client role may write, and every availability read checks it.
--
-- Also pinned here: staff identity (role / project_id) is immutable outside
-- the project owner, so a future wider column grant cannot reopen the
-- self-promotion / cross-tenant path that the narrow grant hides today.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(11);

-- ── fixtures ────────────────────────────────────────────────────────────────
INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES
  ('00000000-0000-0000-0000-000000000000', 'a2800000-0000-0000-0000-000000000001',
   'authenticated', 'authenticated', 'susp-owner@example.test', '', now(),
   '{"provider":"email","providers":["email"],"provisioned_by":"dokan-admin-api"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a2800000-0000-0000-0000-000000000002',
   'authenticated', 'authenticated', 'susp-staff@example.test', '', now(),
   '{"provider":"email","providers":["email"],"provisioned_by":"dokan-admin-api"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a2800000-0000-0000-0000-000000000003',
   'authenticated', 'authenticated', 'susp-admin@example.test', '', now(),
   '{"provider":"email","providers":["email"],"provisioned_by":"dokan-admin-api"}', '{}', now(), now());

INSERT INTO public.projects (id, name, slug, currency, is_active, subscription_expires_at, created_by) VALUES
  ('d2800000-0000-0000-0000-000000000001', 'Suspension A', 'susp-a', 'BHD', true,
   now() + interval '10 days', 'a2800000-0000-0000-0000-000000000001'),
  ('d2800000-0000-0000-0000-000000000002', 'Suspension B', 'susp-b', 'BHD', true,
   now() + interval '10 days', 'a2800000-0000-0000-0000-000000000001');

INSERT INTO public.staff_members (project_id, user_id, role) VALUES
  ('d2800000-0000-0000-0000-000000000001', 'a2800000-0000-0000-0000-000000000001', 'owner'),
  ('d2800000-0000-0000-0000-000000000001', 'a2800000-0000-0000-0000-000000000002', 'staff');

INSERT INTO public.super_admins (user_id) VALUES ('a2800000-0000-0000-0000-000000000003');

-- ── 1-4. availability vs the two switches ───────────────────────────────────
SELECT ok(public.is_project_publicly_available('susp-a'),
  'active store with a paid subscription is available');

UPDATE public.projects SET suspended_at = now()
 WHERE id = 'd2800000-0000-0000-0000-000000000001';

SELECT ok(NOT public.is_project_publicly_available('susp-a'),
  'a suspended store is unavailable even with is_active=true');

UPDATE public.projects SET suspended_at = null, is_active = false
 WHERE id = 'd2800000-0000-0000-0000-000000000001';

SELECT ok(NOT public.is_project_publicly_available('susp-a'),
  'the merchant closing the store still hides it (is_active stays theirs)');

UPDATE public.projects SET is_active = true
 WHERE id = 'd2800000-0000-0000-0000-000000000001';

SELECT ok(public.is_project_publicly_available('susp-a'),
  'clearing the suspension restores availability');

-- ── 5. no client role can write the suspension ──────────────────────────────
SELECT ok(
  NOT has_column_privilege('authenticated', 'public.projects', 'suspended_at', 'UPDATE'),
  'authenticated cannot update projects.suspended_at'
);

-- ── 6-8. staff identity guard (simulating a future wider column grant) ──────
SELECT set_config('request.jwt.claim.sub', 'a2800000-0000-0000-0000-000000000002', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claims',
  '{"sub":"a2800000-0000-0000-0000-000000000002","role":"authenticated"}', true);

SELECT throws_ok(
  $$UPDATE public.staff_members SET role = 'owner'
     WHERE user_id = 'a2800000-0000-0000-0000-000000000002'$$,
  '42501',
  'STAFF_ROLE_OWNER_ONLY',
  'a staff member cannot promote themselves to owner'
);

SELECT throws_ok(
  $$UPDATE public.staff_members SET project_id = 'd2800000-0000-0000-0000-000000000002'
     WHERE user_id = 'a2800000-0000-0000-0000-000000000002'$$,
  '42501',
  'STAFF_TENANT_IMMUTABLE',
  'a staff member cannot move their membership to another tenant'
);

SELECT set_config('request.jwt.claim.sub', 'a2800000-0000-0000-0000-000000000001', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claims',
  '{"sub":"a2800000-0000-0000-0000-000000000001","role":"authenticated"}', true);

SELECT lives_ok(
  $$UPDATE public.staff_members SET role = 'manager'
     WHERE user_id = 'a2800000-0000-0000-0000-000000000002'$$,
  'the project owner may change a member role'
);

-- ── 9-11. deactivate stamps, renewal lifts ─────────────────────────────────
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.sub', 'a2800000-0000-0000-0000-000000000003', true);
SELECT set_config('request.jwt.claim.role', 'service_role', true);
SELECT set_config('request.jwt.claims',
  '{"sub":"a2800000-0000-0000-0000-000000000003","role":"service_role"}', true);

SELECT ok(
  public.super_admin_deactivate_project('d2800000-0000-0000-0000-000000000001',
                                        'a2800000-0000-0000-0000-000000000003'),
  'super-admin deactivate succeeds'
);

SELECT ok(
  (SELECT suspended_at IS NOT NULL FROM public.projects
    WHERE id = 'd2800000-0000-0000-0000-000000000001'),
  'deactivate stamps suspended_at (so is_active cannot undo it)'
);

SELECT public.renew_subscription('d2800000-0000-0000-0000-000000000001', 30,
                                 'a2800000-0000-0000-0000-000000000003');

SELECT ok(
  (SELECT suspended_at IS NULL AND is_active FROM public.projects
    WHERE id = 'd2800000-0000-0000-0000-000000000001'),
  'a renewal lifts the suspension and reopens the store'
);

RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
