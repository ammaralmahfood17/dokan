-- ============================================================================
-- «جديد» badge: a per-product switch, and the RPC that persists it
-- 2026-12-05
-- ============================================================================
-- The public menu marks a product added in the last 48 hours. The merchant must
-- be able to take that mark off immediately (a product can be "new" and still
-- not something they want to shout about, and waiting 48h for it to expire is
-- not a switch). Hence a column on the product, not a constant in the component.
--
-- The badge itself is computed in ONE pure place (src/lib/product-new.ts) and
-- reads created_at, so no denormalised "is_new" column can drift: created_at is
-- already the truth about when a product appeared.
--
-- p_show_new_badge defaults to NULL, NOT true, so an omitted argument means
-- "leave whatever is stored": the POS and any older caller have no badge concept
-- and must not reset a merchant's choice. A new product is inserted with
-- coalesce(p_show_new_badge, true) — the badge is on unless told otherwise.
-- ============================================================================

alter table public.products
  add column if not exists show_new_badge boolean not null default true;

comment on column public.products.show_new_badge is
  '«جديد» badge on the public menu for 48h after created_at; false hides it early.';

-- Signature change: a defaulted parameter creates an OVERLOAD, and a named-arg
-- call would then be ambiguous — drop the old one first (grants re-issued below).
drop function if exists public.upsert_product_with_options(uuid, uuid, text, text, text, numeric, uuid, boolean, text, integer, jsonb, integer);

CREATE OR REPLACE FUNCTION public.upsert_product_with_options(p_project_id uuid, p_product_id uuid, p_name text, p_name_en text, p_description text, p_price numeric, p_category_id uuid, p_is_available boolean, p_image_url text, p_stock integer, p_groups jsonb, p_stock_expected integer DEFAULT NULL::integer, p_show_new_badge boolean DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_product_id uuid;
  v_next_sort integer;
  v_group jsonb;
  v_choice jsonb;
  v_group_id uuid;
  v_gi integer := 0;
  v_ci integer;
  v_choice_count integer;
  v_result jsonb;
begin
  -- ── tenant guard ─────────────────────────────────────────────────────────
  -- Mirrors the products/option_* write policies. An invoker call from an
  -- unauthenticated session has auth.uid() = NULL, so has_project_role() is
  -- false and the call is refused (42501) — never silently ignored.
  if not public.has_project_role(p_project_id, array['owner', 'manager']) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  -- ── input validation ─────────────────────────────────────────────────────
  -- The form validates first (so the user sees a specific Arabic message), and
  -- these guards are the second line for a caller that skips the form.
  if coalesce(trim(p_name), '') = '' then
    raise exception 'NAME_REQUIRED' using errcode = 'P0001';
  end if;
  if p_price is null or p_price < 0 then
    raise exception 'INVALID_PRICE' using errcode = 'P0001';
  end if;
  if p_stock is not null and p_stock < 0 then
    raise exception 'INVALID_STOCK' using errcode = 'P0001';
  end if;

  if p_category_id is not null and not exists (
    select 1 from public.categories c
     where c.id = p_category_id and c.project_id = p_project_id
  ) then
    raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0001';
  end if;

  -- Every group must carry at least one variety. The form refuses this too,
  -- but an empty group renders as nothing on the menu, so it is rejected here
  -- rather than stored as dead weight (same rule as the form).
  for v_group in select value from jsonb_array_elements(coalesce(p_groups, '[]'::jsonb)) loop
    if coalesce(trim(v_group ->> 'name'), '') = '' then
      raise exception 'GROUP_NAME_REQUIRED' using errcode = 'P0001';
    end if;
    select count(*) into v_choice_count
      from jsonb_array_elements(coalesce(v_group -> 'choices', '[]'::jsonb)) c
     where coalesce(trim(c ->> 'name'), '') <> '';
    if v_choice_count = 0 then
      raise exception 'GROUP_NEEDS_CHOICE' using errcode = 'P0001';
    end if;
    for v_choice in select value from jsonb_array_elements(coalesce(v_group -> 'choices', '[]'::jsonb)) loop
      if coalesce(trim(v_choice ->> 'name'), '') = '' then
        raise exception 'CHOICE_NAME_REQUIRED' using errcode = 'P0001';
      end if;
      if coalesce((v_choice ->> 'price')::numeric, -1) < 0 then
        raise exception 'INVALID_CHOICE_PRICE' using errcode = 'P0001';
      end if;
    end loop;
  end loop;

  -- ── the product row ──────────────────────────────────────────────────────
  if p_product_id is null then
    -- Append at the end of the project's list, computed the same way the client
    -- used to (`max(sort_order) + 1`, or 0 for an empty menu).
    select coalesce(max(sort_order), -1) + 1 into v_next_sort
      from public.products
     where project_id = p_project_id;

    insert into public.products (
      project_id, name, name_en, description, price, category_id,
      is_available, image_url, sort_order, stock, show_new_badge
    ) values (
      p_project_id,
      trim(p_name),
      nullif(trim(coalesce(p_name_en, '')), ''),
      nullif(trim(coalesce(p_description, '')), ''),
      p_price,
      p_category_id,
      coalesce(p_is_available, true),
      nullif(trim(coalesce(p_image_url, '')), ''),
      v_next_sort,
      p_stock,
      coalesce(p_show_new_badge, true)
    )
    returning id into v_product_id;
  else
    update public.products
       set name = trim(p_name),
           name_en = nullif(trim(coalesce(p_name_en, '')), ''),
           description = nullif(trim(coalesce(p_description, '')), ''),
           price = p_price,
           category_id = p_category_id,
           is_available = coalesce(p_is_available, true),
           image_url = nullif(trim(coalesce(p_image_url, '')), ''),
           stock = p_stock,
           -- The «جديد» switch: only when the caller sends one (the POS and the
           -- older callers omit it and must not flip a merchant's choice).
           show_new_badge = coalesce(p_show_new_badge, show_new_badge)
     where id = p_product_id
       and project_id = p_project_id
       -- Compare-and-set: only overwrite the stock the caller actually SAW.
       -- A sale that lands between opening the form and saving used to be erased
       -- by the stale number, making already-sold portions sellable again.
       and (p_stock_expected is null or stock is not distinct from p_stock_expected)
    returning id into v_product_id;

    -- A wrong project (or a row RLS hides) matches nothing: report it as a
    -- missing product instead of returning a success the UI would trust.
    if v_product_id is null then
      -- Distinguish "wrong project / gone" from "the stock moved under you":
      -- the second is a reload-and-retry, not a missing product.
      if exists (
        select 1 from public.products
         where id = p_product_id and project_id = p_project_id
      ) then
        raise exception 'STOCK_CHANGED' using errcode = 'P0001';
      end if;
      raise exception 'PRODUCT_NOT_FOUND' using errcode = 'P0001';
    end if;
  end if;

  -- ── the option tree ──────────────────────────────────────────────────────
  -- Wholesale replace, not a diff — same reasoning as the code it replaces:
  -- the tree is tiny, deleting a group cascades to its varieties, and no
  -- durable row references a choice id (an order line keeps a name+price
  -- SNAPSHOT in `order_items.addons`), so a diff would buy nothing.
  delete from public.option_groups where product_id = v_product_id;

  for v_group in select value from jsonb_array_elements(coalesce(p_groups, '[]'::jsonb)) loop
    insert into public.option_groups (product_id, name, min_select, max_select, sort_order)
    values (
      v_product_id,
      trim(v_group ->> 'name'),
      coalesce((v_group ->> 'min_select')::integer, 0),
      coalesce((v_group ->> 'max_select')::integer, 1),
      v_gi
    )
    returning id into v_group_id;

    v_ci := 0;
    for v_choice in select value from jsonb_array_elements(coalesce(v_group -> 'choices', '[]'::jsonb)) loop
      insert into public.option_choices (group_id, name, price, is_available, sort_order)
      values (
        v_group_id,
        trim(v_choice ->> 'name'),
        coalesce((v_choice ->> 'price')::numeric, 0),
        coalesce((v_choice ->> 'is_available')::boolean, true),
        v_ci
      );
      v_ci := v_ci + 1;
    end loop;

    v_gi := v_gi + 1;
  end loop;

  -- ── return the saved product WITH its tree ───────────────────────────────
  -- The caller used to re-select this with a nested `option_groups(*,
  -- option_choices(*))` after saving (one more round trip, and a second chance
  -- to read a half-written tree). Returning it from inside the transaction
  -- means the payload the UI renders is the row that was actually committed.
  select to_jsonb(p) || jsonb_build_object(
           'option_groups', coalesce((
             select jsonb_agg(
                      jsonb_build_object(
                        'id', g.id,
                        'product_id', g.product_id,
                        'name', g.name,
                        'name_en', g.name_en,
                        'min_select', g.min_select,
                        'max_select', g.max_select,
                        'sort_order', g.sort_order,
                        'created_at', g.created_at,
                        'option_choices', coalesce((
                          select jsonb_agg(
                                   jsonb_build_object(
                                     'id', c.id,
                                     'group_id', c.group_id,
                                     'name', c.name,
                                     'name_en', c.name_en,
                                     'price', c.price,
                                     'is_available', c.is_available,
                                     'sort_order', c.sort_order,
                                     'created_at', c.created_at
                                   ) order by c.sort_order, c.name
                                 )
                            from public.option_choices c
                           where c.group_id = g.id
                        ), '[]'::jsonb)
                      ) order by g.sort_order, g.name
                    )
               from public.option_groups g
              where g.product_id = p.id
           ), '[]'::jsonb)
         )
    into v_result
    from public.products p
   where p.id = v_product_id;

  return v_result;
end;
$function$;

revoke all on function public.upsert_product_with_options(uuid, uuid, text, text, text, numeric, uuid, boolean, text, integer, jsonb, integer, boolean) from public, anon;
grant execute on function public.upsert_product_with_options(uuid, uuid, text, text, text, numeric, uuid, boolean, text, integer, jsonb, integer, boolean) to authenticated, service_role;
