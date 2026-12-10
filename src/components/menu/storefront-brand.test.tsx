import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MenuCover } from '@/components/menu/menu-cover';
import { MenuProductRow, type MenuProduct } from '@/components/menu/product-card';

/**
 * Wave 0 render guards (2026-12-10).
 *
 * The live store has no photographs and no cover fields filled yet, so the new
 * layouts cannot be proven by looking at production. These assertions render the
 * components directly: a photo dish becomes a card with an image, a dish without
 * one stays a row, and a store with nothing filled gets NO cover block at all
 * (the menu it always had).
 */
function product(overrides: Partial<MenuProduct> = {}): MenuProduct {
  return {
    id: 'p1',
    name: 'شاي كرك',
    price: 1.5,
    description: 'شاي بالحليب',
    image_url: null,
    is_available: true,
    stock: null,
    option_groups: [],
    ...overrides,
  } as unknown as MenuProduct;
}

const rowProps = {
  currency: 'BHD',
  isFirst: false,
  lastAdded: false,
  quantity: 0,
  displayName: 'شاي كرك',
  onQuickAdd: () => {},
  onAddWithChoice: () => {},
  onDecrement: () => {},
};

describe('dish card (Wave 0)', () => {
  it('renders a photographic card with the image when the dish has one', () => {
    const html = renderToStaticMarkup(
      <MenuProductRow
        {...rowProps}
        product={product({ image_url: 'https://example.supabase.co/storage/v1/object/public/x.jpg' })}
      />
    );
    expect(html).toContain('<article');
    expect(html).toContain('aspect-[4/3]');
    expect(html).toContain('img');
  });

  it('keeps the compact row — and no image box — when the dish has no photo', () => {
    const html = renderToStaticMarkup(<MenuProductRow {...rowProps} product={product()} />);
    expect(html).not.toContain('<article');
    expect(html).not.toContain('aspect-[4/3]');
    // The behaviour is identical in both layouts.
    expect(html).toContain('إضافة شاي كرك إلى السلة');
  });

  it('shows calories and allergens as chips, and hides them when absent', () => {
    const withMeta = renderToStaticMarkup(
      <MenuProductRow {...rowProps} product={product({ calories: 240, allergens: ['جلوتين', 'مكسرات'] })} />
    );
    expect(withMeta).toContain('240');
    expect(withMeta).toContain('سعرة');
    expect(withMeta).toContain('جلوتين');
    expect(withMeta).toContain('مكسرات');

    const without = renderToStaticMarkup(<MenuProductRow {...rowProps} product={product()} />);
    expect(without).not.toContain('سعرة');
  });

  it('shows 0 calories (water is a real value, not «unknown»)', () => {
    const html = renderToStaticMarkup(<MenuProductRow {...rowProps} product={product({ calories: 0 })} />);
    expect(html).toContain('سعرة');
  });

  it('collapses more than three allergens into a «+n» chip', () => {
    const html = renderToStaticMarkup(
      <MenuProductRow
        {...rowProps}
        product={product({ allergens: ['a1', 'a2', 'a3', 'a4', 'a5'] })}
      />
    );
    expect(html).toContain('a3');
    expect(html).not.toContain('a4');
    // <Num> wraps the count in a bdi, so the chip reads «+» then the number.
    expect(html).toContain('>+<bdi');
  });
});

describe('shop cover (Wave 0)', () => {
  const empty = {
    name: 'يوكا',
    logoUrl: null,
    tagline: null,
    openingHours: null,
    mapUrl: null,
    instagramUrl: null,
    snapchatUrl: null,
    tiktokUrl: null,
  };

  it('renders nothing when the merchant filled nothing — the old menu, unchanged', () => {
    expect(renderToStaticMarkup(<MenuCover {...empty} />)).toBe('');
  });

  it('renders tagline, hours, map and only the socials that exist', () => {
    const html = renderToStaticMarkup(
      <MenuCover
        {...empty}
        tagline="قهوة مختصة"
        openingHours="7 ص - 11 م"
        mapUrl="https://maps.app.goo.gl/abc"
        instagramUrl="https://instagram.com/yucca"
      />
    );
    expect(html).toContain('قهوة مختصة');
    expect(html).toContain('7 ص - 11 م');
    expect(html).toContain('href="https://maps.app.goo.gl/abc"');
    expect(html).toContain('href="https://instagram.com/yucca"');
    expect(html).not.toContain('tiktok.com');
    expect(html).not.toContain('snapchat.com');
  });

  it('refuses a non-http link even if it reached the database', () => {
    const html = renderToStaticMarkup(
      <MenuCover {...empty} tagline="x" mapUrl="javascript:alert(1)" instagramUrl="data:text/html,hi" />
    );
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('data:text/html');
  });
});
