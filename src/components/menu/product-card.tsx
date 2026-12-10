'use client';

// Public menu product card (Design System v2.0 §5).
//
// Two layouts, one behaviour:
//   * WITH a photo — a full-bleed 4:3 image on top, then the name, the short
//     description, the calorie/allergen chips, and the price with the add
//     control. This is the layout a customer actually looks at (Wave 0,
//     2026-12-10): the list row made every dish look the same, and a shop
//     that photographs its food got no benefit from it.
//   * WITHOUT a photo — the original compact row (72px thumbnail when one
//     exists at all, text first). Never a half-empty card: a missing photo
//     must not reserve the space it would have taken.
//
// Behaviour is identical in both: sold-out blocks the tap, stock caps the
// stepper, free add-on chips open the picker, and every control keeps its
// 44px target and its aria-label.
import Image from 'next/image';
import { memo } from 'react';
import { Check, Flame, Minus, Plus, X } from 'lucide-react';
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

/** The most allergens a card shows before it stops being a card. */
const MAX_ALLERGEN_CHIPS = 3;

/** The 44px add / stepper block, shared by both layouts. */
function AddControl({
  displayName,
  quantity,
  soldOut,
  atMax,
  lastAdded,
  onQuickAdd,
  onDecrement,
}: {
  displayName: string;
  quantity: number;
  soldOut: boolean;
  atMax: boolean;
  lastAdded: boolean;
  onQuickAdd: () => void;
  onDecrement: () => void;
}) {
  if (soldOut) {
    return (
      <span
        role="presentation"
        className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--color-surface-sunken)] text-[var(--color-text-secondary)]"
      >
        <X className="h-5 w-5" aria-hidden="true" />
      </span>
    );
  }
  if (quantity === 0) {
    return (
      <button
        type="button"
        onClick={onQuickAdd}
        aria-label={`إضافة ${displayName} إلى السلة`}
        className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--color-border-strong)] text-[var(--color-text)] transition-colors hover:bg-[var(--color-hover)] active:scale-[0.98]"
      >
        {lastAdded ? (
          <Check className="h-5 w-5" aria-hidden="true" />
        ) : (
          <Plus className="h-5 w-5" aria-hidden="true" />
        )}
      </button>
    );
  }
  return (
    <div className="flex h-11 items-center overflow-hidden rounded-full border border-[var(--color-border-strong)] text-[var(--color-text)]">
      <button
        type="button"
        onClick={onDecrement}
        aria-label={`إنقاص كمية ${displayName}`}
        className="flex h-11 w-11 items-center justify-center hover:bg-[var(--color-hover)]"
      >
        <Minus className="h-4 w-4" aria-hidden="true" />
      </button>
      <Num className="min-w-5 text-center text-small font-semibold">{quantity}</Num>
      <button
        type="button"
        onClick={onQuickAdd}
        disabled={atMax}
        aria-disabled={atMax}
        aria-label={`زيادة كمية ${displayName}`}
        className="flex h-11 w-11 items-center justify-center hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Keeps the price row identical in both layouts (price, NEW, sold-out, low stock). */
function PriceMeta({
  product,
  currency,
  isNew,
  soldOut,
  remaining,
}: {
  product: MenuProduct;
  currency: string;
  isNew: boolean;
  soldOut: boolean;
  remaining: number | null;
}) {
  return (
    <div className="flex items-center gap-2">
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
  );
}

/**
 * Calories and allergens, as read from the card (Wave 0). Both are optional and
 * both disappear when the merchant has not filled them — a dish with no data
 * must not render an empty chip. Allergens are the merchant's own words, so
 * they are shown as written, never mapped to a canonical list.
 */
function DishMeta({ calories, allergens }: { calories: number | null; allergens: string[] }) {
  if (calories === null && allergens.length === 0) return null;
  const shown = allergens.slice(0, MAX_ALLERGEN_CHIPS);
  const overflow = allergens.length - shown.length;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {calories !== null && (
        <span className="inline-flex min-h-6 items-center gap-1 rounded-full border border-[var(--color-border)] px-2 text-caption text-[var(--color-text-secondary)]">
          <Flame className="h-3 w-3" aria-hidden="true" />
          <Num>{calories}</Num>
          <span>سعرة</span>
        </span>
      )}
      {shown.map((a) => (
        <span
          key={a}
          className="inline-flex min-h-6 items-center rounded-full border border-[var(--color-border)] px-2 text-caption text-[var(--color-text-secondary)]"
        >
          {a}
        </span>
      ))}
      {overflow > 0 && (
        <span className="inline-flex min-h-6 items-center rounded-full border border-[var(--color-border)] px-2 text-caption text-[var(--color-text-secondary)]">
          +<Num>{overflow}</Num>
        </span>
      )}
    </div>
  );
}

function MenuProductRowBase({
  product,
  currency,
  isFirst,
  lastAdded,
  quantity,
  displayName,
  descriptionText,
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
  /** Description in the active language; falls back to the product's own. */
  descriptionText?: string | null;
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
  const description = descriptionText ?? product.description;
  const allergens = product.allergens ?? [];
  const calories = typeof product.calories === 'number' ? product.calories : null;
  const hasPhoto = Boolean(product.image_url);

  if (hasPhoto) {
    return (
      <article className="my-3 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)]">
        {/* A sold-out card dims the IMAGE, never the text: opacity on the text block
            dropped the price below the 4.5:1 floor (axe caught 50 nodes). */}
        <div className="relative aspect-[4/3] w-full bg-[var(--color-surface-sunken)]">
          <Image
            src={product.image_url as string}
            alt=""
            fill
            // The first photo is the menu's LCP candidate; everything below it
            // is decoded only when the customer scrolls to it.
            priority={isFirst}
            placeholder="blur"
            blurDataURL={BLUR_PLACEHOLDER}
            sizes="(max-width: 640px) 100vw, 360px"
            quality={65}
            className={`object-cover ${soldOut ? 'opacity-50 grayscale' : ''}`}
          />
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={() => (soldOut ? undefined : onQuickAdd(product))}
            aria-label={soldOut ? `${displayName} — غير متوفر` : `إضافة ${displayName} إلى السلة`}
            aria-disabled={soldOut}
            className={`block w-full text-start ${soldOut ? 'cursor-default' : ''}`}
          >
            <h3 lang={langOfText(displayName)} className="text-body font-semibold leading-[1.4]">
              {displayName}
            </h3>
            {description && (
              <p className="mt-0.5 line-clamp-2 text-small leading-[1.6] text-[var(--color-text-secondary)]">
                {description}
              </p>
            )}
          </button>

          <DishMeta calories={calories} allergens={allergens} />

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

          <div className="mt-2.5 flex items-center justify-between gap-2">
            <PriceMeta
              product={product}
              currency={currency}
              isNew={isNew}
              soldOut={soldOut}
              remaining={remaining}
            />
            <AddControl
              displayName={displayName}
              quantity={quantity}
              soldOut={soldOut}
              atMax={atMax}
              lastAdded={lastAdded}
              onQuickAdd={() => onQuickAdd(product)}
              onDecrement={() => onDecrement(product)}
            />
          </div>
        </div>
      </article>
    );
  }

  return (
    <div className="flex items-start gap-3 border-b border-[var(--color-border)] py-4">
      <div className="flex min-w-0 flex-1 flex-col">
        <button
          type="button"
          onClick={() => (soldOut ? undefined : onQuickAdd(product))}
          aria-label={soldOut ? `${displayName} — غير متوفر` : `إضافة ${displayName} إلى السلة`}
          aria-disabled={soldOut}
          className={`min-h-11 text-start ${soldOut ? 'cursor-default' : ''}`}
        >
          <h3 lang={langOfText(displayName)} className="text-body font-semibold leading-[1.4]">
            {displayName}
          </h3>
          {description && (
            <p className="mt-0.5 line-clamp-2 text-small leading-[1.6] text-[var(--color-text-secondary)]">
              {description}
            </p>
          )}
        </button>

        <DishMeta calories={calories} allergens={allergens} />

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

        <div className="mt-1.5">
          <PriceMeta
            product={product}
            currency={currency}
            isNew={isNew}
            soldOut={soldOut}
            remaining={remaining}
          />
        </div>
      </div>

      <div className="flex h-11 shrink-0 items-center">
        <AddControl
          displayName={displayName}
          quantity={quantity}
          soldOut={soldOut}
          atMax={atMax}
          lastAdded={lastAdded}
          onQuickAdd={() => onQuickAdd(product)}
          onDecrement={() => onDecrement(product)}
        />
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
