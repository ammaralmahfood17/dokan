-- ============================================================================
-- Phase 12 — the reverse of the storefront waves (owner instruction, 2026-12-10)
-- ============================================================================
-- The owner asked to undo everything this session shipped. Code is reverted; this
-- file removes the objects those migrations created, so the database does not keep
-- tables and columns nothing reads any more.
--
-- MEASURED BEFORE DROPPING (2026-12-10, production): loyalty_gifts 0 rows,
-- prepaid_packages 0, prepaid_events 0, waitlist_entries 0, counter_links 0,
-- products with any new field 0, projects with any cover field 0. Nothing of the
-- merchant's is lost by this file — it is a reversal, not a cleanup of real data.
--
-- The four migrations it reverses stay in `supabase/migrations/` on purpose: the
-- applier tracks versions, an applied file cannot be un-applied by deleting it, and
-- the ledger must keep showing what production actually went through.
--
-- Order matters: functions first (they reference the tables), then tables, then
-- the columns the code no longer selects, then the column-scoped grants.
-- Every statement is guarded, so re-running this file is a no-op.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Phase 9 — counter links
-- ---------------------------------------------------------------------------
drop function if exists public.counter_stamp(text, text, text);
drop function if exists public.counter_link_resolve(text);
drop function if exists public.counter_link_revoke(uuid, uuid);
drop function if exists public.counter_link_create(uuid, text, integer, uuid);
drop table if exists public.counter_links;

-- ---------------------------------------------------------------------------
-- Phase 8 — the queue, and the delivery-app links on projects
-- ---------------------------------------------------------------------------
drop function if exists public.waitlist_advance(uuid, text, uuid);
drop function if exists public.waitlist_leave(text);
drop function if exists public.waitlist_status(text);
drop function if exists public.waitlist_join(text, text, text, integer);
drop table if exists public.waitlist_entries;

revoke select (delivery_apps) on table public.projects from anon;
revoke update (delivery_apps) on table public.projects from authenticated;
alter table public.projects drop column if exists delivery_apps;

-- ---------------------------------------------------------------------------
-- Phase 7 — gifts and prepaid packages
-- ---------------------------------------------------------------------------
drop function if exists public.prepaid_redeem(uuid, text, uuid, text, uuid);
drop function if exists public.prepaid_sell(uuid, text, uuid, text, uuid);
drop function if exists public.loyalty_gift_claim(uuid, text, text, uuid);
drop function if exists public.loyalty_gift_create(uuid, text, integer, text, uuid);
drop table if exists public.prepaid_events;
drop table if exists public.prepaid_packages;
drop table if exists public.loyalty_gifts;

-- ---------------------------------------------------------------------------
-- Wave 0 — the cover fields and the dish-card fields
-- ---------------------------------------------------------------------------
revoke select (tagline, opening_hours, map_url, instagram_url, snapchat_url, tiktok_url)
  on table public.projects from anon;
revoke update (tagline, opening_hours, map_url, instagram_url, snapchat_url, tiktok_url)
  on table public.projects from authenticated;

alter table public.projects
  drop column if exists tagline,
  drop column if exists opening_hours,
  drop column if exists map_url,
  drop column if exists instagram_url,
  drop column if exists snapchat_url,
  drop column if exists tiktok_url;

alter table public.products drop constraint if exists products_calories_nonneg;
alter table public.products
  drop column if exists description_en,
  drop column if exists extra_info,
  drop column if exists calories,
  drop column if exists allergens;
