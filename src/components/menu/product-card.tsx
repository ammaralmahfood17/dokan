'use client';

// Public menu product CARD: image, name, short description, price and a 44px
// add control. Rendered inside a 2-column grid (3 from 768px).
import Image from 'next/image';
import { memo } from 'react';
import { Check, CupSoda, Minus, Plus } from 'lucide-react';
import { langOfText } from '@/lib/i18n';
import { isSoldOut, lowStockLabel, maxOrderableQty } from '@/lib/product-stock';
import { isNewProduct } from '@/lib/product-new';
import { freeAddonChoices, hasAddons } from '@/lib/product-options';
import type { Product, ProductOptionGroup } from '@/lib/types';
import { Money, Num } from '@/components/ui/money';

/** Generic blur placeholder for product images — tiny 16×16 grey base64 */
const BLUR_PLACEHOLDER =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAMklEQVQ4T2NkYPj/n4EBBJgYKAQMFFiAKcBAUwsDUx0DxS5gYKA8DCh2AQNlYUBZCgDxpwgRg9RXOAAAAABJRU5ErkJggg==';

export type MenuProduct = Product & { option_groups: ProductOptionGroup[] };

/**
 * Perf (2026-12-27): the grid paints 40+ cards on the first render, each with an image and a
 * stepper. `content-visibility: auto` + `contain-intrinsic-size` (below, on the card element) let
 * the browser skip layout and paint for everything below the fold while keeping the scroll height
 * stable. Rendering hints only: DOM, accessibility tree and the memoised identity are untouched.
 */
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
  // ordering is blocked here and server-side.
  const soldOut = isSoldOut(product);
  const isNew = isNewProduct(product);
  const remaining = lowStockLabel(product);
  const atMax = quantity >= maxOrderableQty(product);
  const freeAddons = freeAddonChoices(product.option_groups ?? []);
  const addonHint = freeAddons.length === 0 && hasAddons(product.option_groups ?? []);

  return (
    <div
      className="flex min-w-0 flex-col rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-2"
      style={{ contentVisibility: 'auto', containIntrinsicSize: '260px' }}
    >
      <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-[var(--radius-md)] bg-[var(--color-surface-sunken)]">
        {product.image_url ? (
          <Image
            src={product.image_url}
            alt=""
            fill
            priority={isFirst}
            placeholder="blur"
            blurDataURL={BLUR_PLACEHOLDER}
            sizes="(min-width: 768px) 240px, 45vw"
            quality={65}
            className={`object-cover ${soldOut ? 'opacity-50 grayscale' : ''}`}
          />
        ) : (
          <CupSoda className="h-8 w-8 text-[var(--color-text-secondary)]" aria-hidden="true" />
        )}
      </div>

      {/* A sold-out card dims the IMAGE, never the text: opacity on the text block
          dropped the price to #1F2320@60% over the warm surface = 4.17:1, below the
          4.5 AA floor (axe caught 50 nodes). The «غير متوفر» badge + grayscale image +
          the absent add button carry the state without touching text contrast. */}
      <div className="flex min-w-0 flex-1 flex-col px-1 pt-2">
        <button
          type="button"
          onClick={() => (soldOut ? undefined : onQuickAdd(product))}
          aria-label={soldOut ? `${displayName} — غير متوفر` : `إضافة ${displayName} إلى السلة`}
          aria-disabled={soldOut}
          className={`min-h-12 text-start ${soldOut ? 'cursor-default' : ''}`}
        >
          <h3 lang={langOfText(displayName)} className="text-body font-semibold leading-[1.4]">
            {displayName}
          </h3>
          {product.description && (
            <p className="mt-0.5 line-clamp-2 text-small leading-[1.6] text-[var(--color-text-secondary)]">
              {product.description}
            </p>
          )}
        </button>

        {(freeAddons.length > 0 || addonHint) && !soldOut && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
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
              <span className="inline-flex min-h-6 items-center gap-0.5 rounded-full bg-[var(--color-primary-tint)] px-2 text-caption font-bold text-[var(--color-text)]">
                <Plus className="h-3 w-3" aria-hidden="true" />
                إضافات
              </span>
            )}
          </div>
        )}

        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1.5">
          <Money
            amount={Number(product.price)}
            currency={currency}
            className="text-small font-semibold text-[var(--color-text)]"
          />
          {/* «جديد» — added in the last 48h and not switched off by the merchant.
              It marks the product, never the price, so it cannot be mistaken for
              a discount. */}
          {isNew && (
            <span className="rounded-full bg-[var(--color-primary-tint)] px-2 py-0.5 text-caption font-bold text-[var(--color-primary)]">
              جديد
            </span>
          )}
          {soldOut && (
            <span className="rounded-full bg-[var(--color-surface-sunken)] px-2 py-0.5 text-caption font-semibold text-[var(--color-text-secondary)]">
              غير متوفر
            </span>
          )}
          {!soldOut && remaining !== null && (
            <span className="text-caption text-[var(--color-text-secondary)]">
              باقي <Num>{remaining}</Num>
            </span>
          )}
        </div>
      </div>

      <div className="mt-2 flex h-12 items-center justify-end">
        {soldOut ? (
          <span
            role="presentation"
            className="flex h-12 w-12 items-center justify-center text-[var(--color-text-secondary)]"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </span>
        ) : quantity === 0 ? (
          <button
            type="button"
            onClick={() => onQuickAdd(product)}
            aria-label={`إضافة ${displayName} إلى السلة`}
            className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-primary)] text-white transition-colors hover:bg-[var(--color-primary-hover)] active:scale-[0.98]"
          >
            {lastAdded ? (
              <Check className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Plus className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        ) : (
          <div className="flex h-12 items-center overflow-hidden rounded-full border border-[var(--color-border-strong)] text-[var(--color-text)]">
            <button
              type="button"
              onClick={() => onDecrement(product)}
              aria-label={`إنقاص كمية ${displayName}`}
              className="flex h-12 w-12 items-center justify-center hover:bg-[var(--color-hover)]"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            <Num className="min-w-5 text-center text-small font-semibold">{quantity}</Num>
            <button
              type="button"
              onClick={() => onQuickAdd(product)}
              disabled={atMax}
              aria-disabled={atMax}
              aria-label={`زيادة كمية ${displayName}`}
              className="flex h-12 w-12 items-center justify-center hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Perf: memoised so a cart tap re-renders only the row it touched, not the
 * whole list. Safe because every prop is either a stable reference (product,
 * the useCallback handlers) or a primitive that changes only for that row.
 */
export const MenuProductRow = memo(MenuProductRowBase);
