import { unstable_cache } from 'next/cache';
import { createAnonClient } from '@/lib/supabase/anon';
import { getPublicProject } from '@/lib/public-project';
import type { Category, Product, ProductOptionGroup } from '@/lib/types';
import { normalizeDailyStock } from '@/lib/product-stock';
import { businessDateFor } from '@/lib/business-day';

/**
 * The public storefront reads shared by the QR menu and the pickup page.
 * Both cache under the same tags, so a menu edit or an archive purges both.
 */

/** Cached by slug for 60s; tagged `store-<slug>` so an archive can purge it. */
export function getCachedProject(slug: string) {
  return unstable_cache(() => getPublicProject(slug), ['menu-project', slug], {
    revalidate: 60,
    tags: [`store-${slug}`],
  })();
}

/**
 * The catalogue does not depend on the table (H8: the cache key used to include
 * it, keeping one copy per table). Tagged `menu-<id>` for on-demand invalidation.
 */
export async function getMenuData(projectId: string, dayEndHour?: number | null) {
  return unstable_cache(
    async () => {
      const supabase = createAnonClient();
      const [{ data: categories }, { data: products }] = await Promise.all([
        supabase
          .from('categories')
          .select('id, name, sort_order, is_active')
          .eq('project_id', projectId)
          .eq('is_active', true)
          .order('sort_order', { ascending: true }),
        // Explicit columns, never `*`: `anon` holds a table-level SELECT, so a
        // future internal column (a cost price, a supplier note) would ship to
        // every customer the day it is added.
        supabase
          .from('products')
          .select(
            'id, project_id, category_id, name, name_en, description, price, image_url, is_available, stock, daily_stock, stock_day, sort_order, created_at, show_new_badge, option_groups(id, product_id, name, name_en, min_select, max_select, sort_order, option_choices(id, group_id, name, name_en, price, is_available, sort_order))'
          )
          .eq('project_id', projectId)
          .order('is_available', { ascending: false })
          .order('sort_order'),
      ]);
      return {
        categories: (categories ?? []) as Category[],
        // Daily portions: a count from yesterday is not today's stock — the menu
        // must read the same «sold out until counted» state the order RPC enforces.
        products: normalizeDailyStock(
          (products ?? []) as (Product & { option_groups: ProductOptionGroup[] })[],
          businessDateFor(dayEndHour)
        ),
      };
    },
    ['menu-data', projectId, String(dayEndHour ?? 0)],
    { revalidate: 60, tags: [`menu-${projectId}`] }
  )();
}
