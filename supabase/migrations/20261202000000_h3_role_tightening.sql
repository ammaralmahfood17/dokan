-- H3 (audit 2026-11-30): role tightening for Telegram linking and product images.
--
-- WHY: /dashboard/settings is owner-only and /dashboard/products is owner+manager, but the
-- policies behind them only asked `is_project_member` — so a kitchen/staff account could:
--   * unlink the store's Telegram chat (the only alert channel estikana has) or bind its own,
--   * replace or delete any product photo in the bucket.
-- The API routes now also gate the role; these policies make the database agree, so a direct
-- PostgREST/Storage call from a staff session cannot do what the UI forbids.
--
-- Reads stay member-scoped on purpose (staff legitimately sees the linked-chat status).
-- role helper: public.has_project_role(p_project_id uuid, p_roles text[])

-- ---------------------------------------------------------------- telegram_link_codes
drop policy if exists telegram_link_codes_insert on public.telegram_link_codes;
create policy telegram_link_codes_insert on public.telegram_link_codes
  for insert to authenticated
  with check (public.has_project_role(project_id, array['owner', 'manager']::text[]));

-- -------------------------------------------------------------------- telegram_links
drop policy if exists telegram_links_insert on public.telegram_links;
create policy telegram_links_insert on public.telegram_links
  for insert to authenticated
  with check (public.has_project_role(project_id, array['owner', 'manager']::text[]));

drop policy if exists telegram_links_delete on public.telegram_links;
create policy telegram_links_delete on public.telegram_links
  for delete to authenticated
  using (public.has_project_role(project_id, array['owner', 'manager']::text[]));

-- ------------------------------------------------------------- storage: product-images
-- The first path segment is the project id (0012_product_images_bucket.sql).
drop policy if exists product_images_member_insert on storage.objects;
create policy product_images_manager_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and public.has_project_role(((storage.foldername(name))[1])::uuid, array['owner', 'manager']::text[])
  );

drop policy if exists product_images_member_update on storage.objects;
create policy product_images_manager_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'product-images'
    and public.has_project_role(((storage.foldername(name))[1])::uuid, array['owner', 'manager']::text[])
  );

drop policy if exists product_images_member_delete on storage.objects;
create policy product_images_manager_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'product-images'
    and public.has_project_role(((storage.foldername(name))[1])::uuid, array['owner', 'manager']::text[])
  );
