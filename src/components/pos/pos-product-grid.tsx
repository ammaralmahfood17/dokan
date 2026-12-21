'use client';

import { Search, X, ChevronLeft } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { ProductCard } from '@/components/pos/product-card';
import { FilterPill } from '@/components/ui/filter-pill';
import type { OrderType, Product, ProductWithOptions } from '@/lib/types';

const ORDER_TYPES: [OrderType, string][] = [
  ['drivethru', 'سيارة'],
  ['dinein', 'طاولة'],
];

/**
 * The POS left column: the mobile order-type switch, the cashier search, and
 * the product grid.
 *
 * Extracted verbatim from `pos-client.tsx` (architecture review 2026-10-13,
 * wave 4 phase b).
 *
 * audit T1 #15: the order-type buttons are FILTER buttons over one visible
 * region, not tabs with panels — `role="tab"` without panels is a
 * half-implemented pattern axe flags (aria-required-children), so they carry
 * `aria-pressed` like the app's other filters.
 */
export function PosProductGrid({
  type,
  onTypeChange,
  submitting,
  query,
  onQueryChange,
  onSearchKeyDown,
  searchRef,
  products,
  categories = [],
  category,
  onCategoryChange,
  queryIsActive,
  currency,
  onSelect,
}: {
  type: OrderType;
  onTypeChange: (value: OrderType) => void;
  submitting: boolean;
  query: string;
  onQueryChange: (value: string) => void;
  onSearchKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  products: ProductWithOptions[];
  /** Menu categories for the cashier filter (UX-17); empty = no chips rendered. */
  categories?: { id: string; name: string }[];
  category: string | null;
  onCategoryChange: (id: string | null) => void;
  /** The trimmed query — decides which empty state to show. */
  queryIsActive: boolean;
  currency: string;
  /** The card hands back a `Product`; the caller narrows it to the loaded row. */
  onSelect: (product: Product) => void;
}) {
  // Category bar overflow hint: when the chips run past the inline-end edge a soft
  // fade marks that they scroll instead of the last chip looking simply cut off.
  // Measured, so a bar that fits does not get a fake fade.
  const catScrollRef = useRef<HTMLDivElement>(null);
  const [catsOverflow, setCatsOverflow] = useState(false);
  useEffect(() => {
    const el = catScrollRef.current;
    if (!el) return;
    const check = () => {
      // RTL scrollers report scrollLeft as negative (or positive in Safari).
      setCatsOverflow(Math.abs(el.scrollLeft) + el.clientWidth < el.scrollWidth - 4);
    };
    check();
    el.addEventListener('scroll', check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', check);
      ro.disconnect();
    };
  }, [categories.length]);

  return (
    <div className="min-w-0">
      {/* Order type. Visible up to xl — the docked cart column only exists at ≥1280,
          so below that this is the cashier's only control (md:hidden used to hide it
          on every tablet, leaving the POS stuck on «سيارة»). */}
      <div
        className="mb-3 flex gap-1 rounded-[var(--radius-md)] bg-[var(--color-surface-sunken)] p-1 xl:hidden"
        role="group"
        aria-label="نوع الطلب"
      >
        {ORDER_TYPES.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={type === value}
            onClick={() => onTypeChange(value)}
            disabled={submitting}
            className={`min-h-11 flex-1 rounded-[var(--radius-sm)] text-sm font-semibold transition-colors ${
              type === value
                ? 'bg-[var(--color-surface)] text-[var(--color-text)]'
                : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Cashier search — desktop "/" shortcut, Enter quick-adds top hit */}
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]" />
        <input
          ref={searchRef}
          type="search"
          inputMode="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={onSearchKeyDown}
          placeholder="ابحث عن منتج… ( / )"
          aria-label="ابحث عن منتج"
          maxLength={60}
          className="input min-h-11 w-full ps-10! pe-12!"
          style={{ borderRadius: 'var(--radius-md)' }}
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange('')}
            aria-label="مسح البحث"
            className="absolute end-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-[var(--color-text-muted)] hover:bg-[var(--color-surface-sunken)] hover:text-[var(--color-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Category filter — the menu's own categories, so a cashier reaches «شاي كرك»
          in one tap instead of scrolling a 30-item grid (UX-17). */}
      {categories.length > 0 && (
        <div className="mb-3 flex items-center gap-2">
          <div
            ref={catScrollRef}
            className="flex min-w-0 flex-1 snap-x gap-2 overflow-x-auto pb-1"
            role="group"
            aria-label="تصنيفات المنتجات"
          >
            {[{ id: null, name: 'الكل' }, ...categories].map((c) => (
              <FilterPill
                key={c.id ?? 'all'}
                active={category === c.id}
                onClick={() => onCategoryChange(c.id)}
                className="snap-start"
              >
                {c.name}
              </FilterPill>
            ))}
          </div>
          {/* The last chip used to look clipped with no hint that the row scrolls.
              A real 44px control in flow (only when there is more to the inline end)
              beats an overlay: it never covers a chip label, and a gradient is
              off-system anyway (§9). */}
          {catsOverflow && (
            <button
              type="button"
              aria-label="عرض بقية التصنيفات"
              onClick={() =>
                catScrollRef.current?.scrollBy({ left: -160, behavior: 'smooth' })
              }
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text)]"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {!products.length ? (
        <div className="card empty">
          <h2 className="mb-2 text-base font-bold text-[var(--color-text)]">{queryIsActive ? 'لا توجد نتائج مطابقة' : 'ما فيه منتجات متاحة حاليًا'}</h2>
          <p className="text-sm">
            {queryIsActive ? `لا يوجد منتج باسم «${query.trim()}».` : 'أضف منتجاتك من صفحة المنتجات.'}
          </p>
        </div>
      ) : (
        <div
          data-pos-grid
          className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3"
        >
          {products.map((p) => (
            <ProductCard key={p.id} product={p} currency={currency} onSelect={onSelect} />
          ))}
        </div>
      )}
    </div>
  );
}
