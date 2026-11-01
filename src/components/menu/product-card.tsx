'use client';

// D2: Public menu product row — extracted from menu-client.tsx renderProduct().
// D4: the card's content is a real <button> for keyboard access; the add /
// stepper controls are separate 44px touch targets (Calm Surface mockup:
// bordered grid card with a circle add button that becomes a stepper).
// v1.1 Calm Surface: borders instead of shadows, indigo restricted to the
// add control, tabular Latin numerals for the price.
import Image from 'next/image';
import { memo } from 'react';
import { Check, Minus, Plus, X } from 'lucide-react';
import { formatMoney } from '@/lib/utils';
import { langOfText } from '@/lib/i18n';
import { isSoldOut, lowStockLabel, maxOrderableQty } from '@/lib/product-stock';
import { freeAddonChoices, hasAddons } from '@/lib/product-options';
import type { Product, ProductOptionGroup } from '@/lib/types';

/** Generic blur placeholder for product images — tiny 16×16 grey base64 */
const BLUR_PLACEHOLDER =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAMklEQVQ4T2NkYPj/n4EBBJgYKAQMFFiAKcBAUwsDUx0DxS5gYKA8DCh2AQNlYUBZCgDxpwgRg9RXOAAAAABJRU5ErkJggg==';

export type MenuProduct = Product & { option_groups: ProductOptionGroup[] };

function MenuProductRowBase({
  product,
  currency,
  isFirst,
  lastAdded,
  quantity,
  displayName,
  onQuickAdd,
  onAddWithChoice,
  onDecrement,
}: {
  product: MenuProduct;
  currency: string;
  isFirst: boolean;
  lastAdded: boolean;
  /** Current qty of this product in the cart (0 = add circle, >0 = stepper). */
  quantity: number;
  /** Name in the active language (ar default, en when available + toggled). */
  displayName: string;
  onQuickAdd: (p: MenuProduct) => void;
  /** Open the picker with one free variety already chosen (an add-on chip). */
  onAddWithChoice: (p: MenuProduct, choiceId: string) => void;
  onDecrement: (p: MenuProduct) => void;
}) {
  // UX-6: sold-out items stay visible, greyed, with a «غير متوفر» badge —
  // customers shouldn't conclude the store shrank when an item is marked
  // unavailable. Ordering is blocked both here and server-side (order API).
  // 0018: a tracked product with no portions left reads as sold out too.
  const soldOut = isSoldOut(product);
  // «باقي N» — only while it is still orderable and the count is low enough to
  // matter (lowStockLabel returns null for untracked / sold-out / plenty).
  const remaining = lowStockLabel(product);
  const atMax = quantity >= maxOrderableQty(product);
  // The add-ons the customer can SEE before tapping: free, optional varieties.
  // Paid ones stay inside the sheet, where the running total is live.
  const freeAddons = freeAddonChoices(product.option_groups ?? []);
  const addonHint = freeAddons.length === 0 && hasAddons(product.option_groups ?? []);
  return (
    <div className="relative flex flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] transition-colors duration-150 hover:border-[var(--color-border-strong)]">
      {soldOut && (
        <span className="absolute start-2 top-2 z-10 rounded-full bg-[var(--color-text)] px-2.5 py-1 text-caption font-bold text-white">
          غير متوفر
        </span>
      )}
      {!soldOut && remaining !== null && (
        <span className="absolute end-2 top-2 z-10 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-2 py-0.5 text-caption font-bold text-[var(--color-text-secondary)]">
          باقي <span dir="ltr">{remaining}</span>
        </span>
      )}
      <button
        type="button"
        onClick={() => (soldOut ? undefined : onQuickAdd(product))}
        aria-label={soldOut ? `${displayName} — غير متوفر` : `إضافة ${displayName} إلى السلة`}
        aria-disabled={soldOut}
        className={`flex min-w-0 flex-col text-start lg:flex-none ${product.image_url ? '' : 'min-h-11 justify-center'} ${soldOut ? 'cursor-default' : ''}`}
      >
        {product.image_url ? (
          <Image
            src={product.image_url}
            alt={displayName}
            width={400}
            height={328}
            priority={isFirst}
            placeholder="blur"
            blurDataURL={BLUR_PLACEHOLDER}
            sizes="(max-width: 767px) 46vw, (max-width: 1023px) 32vw, 320px"
            quality={65}
            className={`aspect-[1/0.82] w-full bg-[var(--color-surface-sunken)] object-cover ${
              soldOut ? 'opacity-50 grayscale' : ''
            }`}
          />
        ) : (
          // No image: do NOT reserve a 40%-height placeholder. A 9-item menu without
          // photos measured 4348px tall at 375px, most of it empty grey boxes; the
          // card now collapses to name + description and the grid stays scannable.
          null
        )}
        <div
          className={`flex min-w-0 flex-1 flex-col gap-1 px-3 ${product.image_url ? 'pt-2.5' : 'pt-3'} ${soldOut ? 'opacity-60' : ''}`}
        >
          {/* audit T1 #8: `displayName` is the English `name_en` when the toggle is EN, so an
              Arabic page can hold English text. Marked per element by the text's own script. */}
          <h3 lang={langOfText(displayName)} className="line-clamp-2 text-sm font-bold leading-[1.4]">
            {displayName}
          </h3>
          {product.description && (
            <p className="line-clamp-2 text-caption leading-[1.55] text-[var(--color-text-secondary)]">
              {product.description}
            </p>
          )}
        </div>
      </button>
      {(freeAddons.length > 0 || addonHint) && !soldOut && (
        <div className="flex flex-wrap gap-1 px-3 pb-1">
          {freeAddons.length > 0 ? (
            freeAddons.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onAddWithChoice(product, c.id)}
                aria-label={`إضافة ${displayName} مع ${c.name}`}
                className="chip-addon"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                {c.name}
              </button>
            ))
          ) : (
            <span className="inline-flex min-h-6 items-center gap-0.5 rounded-full bg-[var(--color-primary-tint)] px-2 text-caption font-bold text-[var(--color-primary)]">
              <Plus className="h-3 w-3" aria-hidden="true" />
              إضافات
            </span>
          )}
        </div>
      )}
      <div className="flex items-center justify-between gap-2 px-3 pb-3 pt-2">
        <span className="whitespace-nowrap font-mono text-sm font-bold tabular-nums text-[var(--color-text)]" dir="ltr">
          {formatMoney(Number(product.price), currency)}
        </span>
        {soldOut ? (
          <span
            role="presentation"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--color-surface-sunken)] text-[var(--color-text-muted)]"
          >
            <X className="h-5 w-5" />
          </span>
        ) : quantity === 0 ? (
          <button
            type="button"
            onClick={() => onQuickAdd(product)}
            aria-label={`إضافة ${displayName} إلى السلة`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary-tint)] text-[var(--color-primary)] transition-colors duration-150 hover:bg-[var(--color-primary)] hover:text-white active:scale-95"
          >
            {lastAdded ? <Check className="h-5 w-5" /> : <Plus className="h-5 w-5" />}
          </button>
        ) : (
          <div className="flex h-11 shrink-0 items-center overflow-hidden rounded-full bg-[var(--color-primary)] text-white">
            <button
              type="button"
              onClick={() => onDecrement(product)}
              aria-label={`إنقاص كمية ${displayName}`}
              className="flex h-11 w-11 items-center justify-center transition-colors hover:bg-white/15"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="min-w-5 text-center text-label font-bold tabular-nums">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => onQuickAdd(product)}
              disabled={atMax}
              aria-disabled={atMax}
              aria-label={`زيادة كمية ${displayName}`}
              className="flex h-11 w-11 items-center justify-center transition-colors hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Perf: memoised so a cart tap re-renders only the card it touched, not the
 * whole grid. Safe because every prop is either a stable reference (product,
 * the useCallback handlers) or a primitive that changes only for that card
 * (quantity, lastAdded).
 */
export const MenuProductRow = memo(MenuProductRowBase);
