import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProductCard, type ProductWithOptions } from '@/components/dashboard/products/product-card';

/**
 * Daily portions (2026-12-16): on the dashboard grid a daily-stock product
 * counted YESTERDAY must read «خلص» — the same rule the order RPC enforces —
 * without the raw `stock` being touched (the edit form's compare-and-set).
 */
function makeProduct(overrides: Partial<ProductWithOptions> = {}): ProductWithOptions {
  return {
    id: 'p1',
    project_id: 'pr1',
    category_id: null,
    name: 'شعيرية',
    name_en: null,
    description: null,
    price: 1.5,
    image_url: null,
    is_available: true,
    stock: 5,
    daily_stock: true,
    stock_day: '2026-12-19',
    sort_order: 0,
    option_groups: [],
    ...overrides,
  } as unknown as ProductWithOptions;
}

function render(product: ProductWithOptions, businessDate: string) {
  return renderToStaticMarkup(
    <ProductCard
      product={product}
      currency="BHD"
      businessDate={businessDate}
      bulkMode={false}
      selected={false}
      onOpen={() => {}}
      onToggleSelect={() => {}}
      onToggleAvailability={() => {}}
    />
  );
}

describe('ProductCard — daily portions', () => {
  it('shows «خلص» when today’s count has not been entered yet', () => {
    const html = render(makeProduct(), '2026-12-20');
    expect(html).toContain('خلص');
    expect(html).not.toContain('باقي');
  });

  it('shows the remaining number once it was counted today', () => {
    const html = render(makeProduct({ stock: 3, stock_day: '2026-12-20' }), '2026-12-20');
    expect(html).toContain('باقي');
    expect(html).not.toContain('خلص');
  });

  it('leaves a normal tracked product alone', () => {
    const html = render(
      makeProduct({ daily_stock: false, stock_day: null, stock: 5 }),
      '2026-12-20'
    );
    expect(html).toContain('باقي');
    expect(html).not.toContain('خلص');
  });
});
