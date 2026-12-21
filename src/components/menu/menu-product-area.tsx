'use client';

import type { ReactNode, RefObject } from 'react';
import type { Category, ProductWithOptions } from '@/lib/types';
import { SearchInput } from '@/components/ui/search-input';
import { Num } from '@/components/ui/money';

/**
 * The browse area (v2.0 §5): search, then products as a card grid grouped
 * under their category on «الكل», or one flat list inside a chosen category.
 *
 * `renderProduct` stays a caller hand-off because the row is memoised and the
 * handlers behind it must keep the identity the client tuned. `isFirst` marks
 * the priority image.
 */
export function MenuProductArea({
  mainRef,
  showSearch,
  query,
  onQueryChange,
  filtered,
  activeCategory,
  visibleCategories,
  productsByCategory,
  uncategorized,
  categories,
  renderProduct,
  cartBarShown = false,
}: {
  mainRef: RefObject<HTMLElement | null>;
  showSearch: boolean;
  query: string;
  onQueryChange: (value: string) => void;
  filtered: ProductWithOptions[];
  activeCategory: string | 'all';
  visibleCategories: Category[];
  productsByCategory: Map<string, ProductWithOptions[]>;
  uncategorized: ProductWithOptions[];
  categories: Category[];
  /** Cart bar visible: reserve its height at the end of the list (N4). Without a
   *  cart the list needs no bottom pad, so the last row ends near the credit. */
  cartBarShown?: boolean;
  renderProduct: (product: ProductWithOptions, isFirst?: boolean) => ReactNode;
}) {
  return (
    <main ref={mainRef} className={`menu-shell px-4 pt-4 ${cartBarShown ? 'pb-32' : 'pb-10'}`}>
      {showSearch && (
        <SearchInput
          value={query}
          onChange={onQueryChange}
          placeholder="ابحث عن منتج…"
          aria-label="ابحث في القائمة"
          className="mb-4"
        />
      )}

      {!filtered.length ? (
        query.trim() ? (
          <div className="flex flex-col items-center gap-2 px-8 py-14 text-center">
            <p className="text-body font-semibold">ما حصلنا شي يطابق بحثك</p>
            <p className="max-w-[260px] text-small text-[var(--color-text-secondary)]">
              جرّب كلمة ثانية، أو تصفّح الأقسام من الأعلى
            </p>
            <button
              type="button"
              onClick={() => onQueryChange('')}
              className="mt-2 inline-flex min-h-12 items-center rounded-[var(--radius-md)] px-3 text-small font-semibold text-[var(--color-accent)] hover:bg-[var(--color-hover)]"
            >
              مسح البحث
            </button>
          </div>
        ) : (
          <div className="py-14 text-center">
            <h3 className="text-h3 font-semibold">القائمة فارغة</h3>
            <p className="mt-1 text-small text-[var(--color-text-secondary)]">
              لا توجد منتجات متاحة حاليًا.
            </p>
          </div>
        )
      ) : (
        <>
          {activeCategory === 'all' ? (
            <>
              {visibleCategories.map((cat, catIdx) => {
                const catProducts = productsByCategory.get(cat.id) ?? [];
                if (!catProducts.length) return null;
                // 41 rows × image + text was 884ms of Style & Layout on a simulated
                // mid-tier phone (Lighthouse, 2026-12-07). content-visibility skips
                // layout+paint for offscreen categories; `auto` makes the browser
                // remember a section's real height after it is shown once.
                return (
                  <section
                    key={cat.id}
                    className="mb-8 [contain-intrinsic-size:auto_520px] [content-visibility:auto]"
                  >
                    <div className="mb-3 flex items-baseline justify-between gap-2">
                      <h2 className="text-h3 font-semibold">{cat.name}</h2>
                      <p className="text-caption text-[var(--color-text-secondary)]">
                        <Num>{catProducts.length}</Num>{' '}
                        {catProducts.length === 1 ? 'صنف' : 'أصناف'}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                      {catProducts.map((p, idx) => renderProduct(p, idx === 0 && catIdx === 0))}
                    </div>
                  </section>
                );
              })}
              {uncategorized.length > 0 && (
                <section className="mb-8 [contain-intrinsic-size:auto_520px] [content-visibility:auto]">
                  <div className="mb-3 flex items-baseline justify-between gap-2">
                    <h2 className="text-h3 font-semibold">بدون تصنيف</h2>
                    <p className="text-caption text-[var(--color-text-secondary)]">
                      <Num>{uncategorized.length}</Num>{' '}
                      {uncategorized.length === 1 ? 'صنف' : 'أصناف'}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                    {uncategorized.map((p, idx) => renderProduct(p, idx === 0 && categories.length === 0))}
                  </div>
                </section>
              )}
            </>
          ) : (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {filtered.map((p, idx) => renderProduct(p, idx === 0))}
            </div>
          )}
        </>
      )}
    </main>
  );
}
