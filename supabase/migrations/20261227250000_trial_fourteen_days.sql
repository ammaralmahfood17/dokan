-- ============================================================================
-- The trial is 14 days, which is what every page promises
-- 2026-12-27 (audit 2026-12-27, medium batch)
-- ============================================================================
-- `projects.subscription_expires_at` defaulted to now() + 30 days while the landing page, the
-- FAQ, the register screen and the pricing card all say 14 — so a new shop silently got twice
-- the advertised trial. The default is the single place the length is decided; the copy already
-- agreed with 14. Existing rows keep the date they were created with.
-- ============================================================================

alter table public.projects
  alter column subscription_expires_at set default (now() + interval '14 days');

comment on column public.projects.subscription_expires_at is
  'End of the trial/subscription. Default = 14 days from onboarding, the length the public pages promise.';
