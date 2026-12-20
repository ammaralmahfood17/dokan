import { requireCurrentProjectRole } from '@/lib/project';
import { createClient } from '@/lib/supabase/server';
import { ProductsClient } from './products-client';
import type { Category, Product, ProductOptionGroup } from '@/lib/types';
import { businessDateFor } from '@/lib/business-day';

export default async function ProductsPage() {
  const ctx = await requireCurrentProjectRole(['owner', 'manager']);

  const supabase = await createClient();

  const [{ data: categories }, { data: products }, { data: stations }] = await Promise.all([
    supabase
      .from('categories')
      .select('*')
      .eq('project_id', ctx.project.id)
      .order('sort_order'),
    supabase
      .from('products')
      .select('*, option_groups(*, option_choices(*))')
      .eq('project_id', ctx.project.id)
      .order('sort_order'),
    // Phase 2b: the stations a dish can be routed to. Empty for every café.
    supabase
      .from('kitchen_stations')
      .select('id, name')
      .eq('project_id', ctx.project.id)
      .eq('is_active', true)
      .order('position', { ascending: true })
      .order('name', { ascending: true }),
  ]);

  const businessDate = businessDateFor(ctx.project.day_end_hour);

  return (
    <ProductsClient
      projectId={ctx.project.id}
      currency={ctx.project.currency}
      businessDate={businessDate}
      initialCategories={(categories ?? []) as Category[]}
      initialStations={(stations ?? []) as { id: string; name: string }[]}
      initialProducts={
        // Raw rows on purpose: the edit form compares `stock` against the DB
        // (STOCK_CHANGED). The card normalises a daily product for display.
        (products ?? []) as (Product & { option_groups: ProductOptionGroup[] })[]
      }
    />
  );
}
