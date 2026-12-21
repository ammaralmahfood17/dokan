'use client';

// FIX-C-003 (audit 2.4): ProductCard — extracted verbatim from
// products-client.tsx. Grid card: 4:3 image/placeholder, bulk-select ring,
// "متوقف" badge, name/description/price, addon chips. No behavior change.
//
// Wave 5 a11y fix: the card was a `div[role=button]` CONTAINING the availability
// <Toggle> (a real <button role="switch">). axe flagged `nested-interactive` at
// 1280: a switch inside a clickable ancestor is unreachable in the focus order
// and hidden from screen readers as its own control. The card is now a plain
// container, only the media + text block is the edit button, and the
// availability row is that button's SIBLING.
import Image from 'next/image';
import { ImageIcon, Check } from 'lucide-react';
import { Toggle } from '@/components/ui/toggle';
import { formatMoney } from '@/lib/utils';
import { isSoldOut, normalizeDailyStock, remainingStock } from '@/lib/product-stock';
import type { Product, ProductOptionGroup } from '@/lib/types';

export type ProductWithOptions = Product & { option_groups: ProductOptionGroup[] };

export function ProductCard({
  product: p,
  currency,
  businessDate,
  bulkMode,
  selected,
  onOpen,
  onToggleSelect,
  onToggleAvailability,
  toggling,
}: {
  product: ProductWithOptions;
  currency: string;
  /** The shop's trading day — a daily product not counted today reads «خلص». */
  businessDate?: string | null;
  bulkMode: boolean;
  selected: boolean;
  onOpen: () => void;
  onToggleSelect: () => void;
  /** Flip «متاح للطلب» without opening the form — the peak-hour action. */
  onToggleAvailability: () => void;
  toggling?: boolean;
}) {
  // Stock (0018): a tracked product with nothing left reads as unavailable to
  // the merchant too, without touching their manual «متاح للطلب» switch.
  // Normalise a copy for DISPLAY only — `p` stays raw for the edit form, whose
  // stock compare-and-set must match the stored number.
  const shown = p.daily_stock ? normalizeDailyStock([p], businessDate ?? null)[0] : p;
  const left = remainingStock(shown);
  const sold = isSoldOut(shown);

  const media = (
    <div className="relative aspect-[4/3] w-full overflow-hidden bg-[var(--color-surface)]">
      {p.image_url ? (
        // Decorative: the surrounding button already carries the product name.
        <Image
          src={p.image_url}
          alt=""
          fill
          sizes="(max-width: 768px) 50vw, 200px"
          className={`object-cover ${sold ? 'grayscale' : ''}`}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-[var(--color-text-muted)]">
          <ImageIcon className="h-7 w-7" aria-hidden="true" />
        </div>
      )}
      {bulkMode ? (
        <button
          type="button"
          onClick={onToggleSelect}
          aria-label={`اختيار ${p.name}`}
          aria-pressed={selected}
          className={`absolute start-2 top-2 flex h-12 w-12 items-center justify-center rounded-full border-2 bg-[var(--color-surface)] transition-colors ${
            selected
              ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white'
              : 'border-[var(--color-border)] text-transparent'
          }`}
        >
          <Check className="h-5 w-5" aria-hidden="true" />
        </button>
      ) : !p.is_available ? (
        <span className="absolute end-2 top-2 rounded-[var(--radius-xs)] bg-[var(--color-danger)] px-2 py-0.5 text-caption font-bold text-[var(--color-surface)]">
          متوقف
        </span>
      ) : left === 0 ? (
        <span className="absolute end-2 top-2 rounded-[var(--radius-xs)] bg-[var(--color-danger)] px-2 py-0.5 text-caption font-bold text-[var(--color-surface)]">
          خلص
        </span>
      ) : left !== null ? (
        <span className="absolute end-2 top-2 rounded-[var(--radius-xs)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-2 py-0.5 text-caption font-bold text-[var(--color-text-secondary)]">
          باقي <span dir="ltr">{left}</span>
        </span>
      ) : null}
    </div>
  );

  const body = (
    <div className="p-3">
      {/* h2: the grid sits under the page h1, so a card title at h3 skipped a level
          (axe heading-order). The class pins the visual size, so this is semantic only. */}
      <h2 className="line-clamp-1 text-sm font-bold">{p.name}</h2>
      {p.description && (
        <p className="mt-0.5 line-clamp-1 text-caption text-[var(--color-text-secondary)]">
          {p.description}
        </p>
      )}
      <p className="mt-1 text-sm font-bold tabular-nums text-[var(--color-text)]">
        {formatMoney(Number(p.price), currency)}
      </p>

      {p.option_groups?.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {/* One chip per OPTION GROUP (with its variety count), not per variety. */}
          {p.option_groups.slice(0, 2).map((g) => (
            <span
              key={g.id}
              className="rounded-full bg-[var(--color-bg)] px-2 py-0.5 text-caption font-semibold text-[var(--color-text-secondary)]"
            >
              {g.name} · {(g.option_choices ?? []).length}
            </span>
          ))}
          {p.option_groups.length > 2 && (
            <span className="rounded-full bg-[var(--color-bg)] px-2 py-0.5 text-caption font-bold tabular-nums text-[var(--color-primary)]">
              +{p.option_groups.length - 2}
            </span>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div
      key={p.id}
      className={`dashboard-card card overflow-hidden text-start transition active:scale-[0.98] ${
        bulkMode && selected ? 'ring-2 ring-[var(--color-primary)]' : ''
      } ${sold ? 'opacity-60' : ''}`}
    >
      {bulkMode ? (
        <div>
          {media}
          {body}
        </div>
      ) : (
        <button type="button" onClick={onOpen} className="block w-full text-start">
          {media}
          {body}
          {/* The name is the visible card text plus this hint: an aria-label of just
              «تعديل {name}» dropped the price/chips that are on screen (WCAG 2.5.3). */}
          <span className="sr-only"> — تعديل المنتج</span>
        </button>
      )}

      {/* Availability lives in the footer, not as a floating power glyph over
          the image: the label is what makes the state readable (audit
          2026-10-22, P1), and a full-width row keeps the card grid aligned.
          It is a sibling of the edit button — never a child. */}
      {!bulkMode && (
        <div className="flex items-center justify-between gap-2 border-t border-[var(--color-border)] px-3 pb-3 pt-2">
          <span
            className={`text-caption font-bold ${
              p.is_available ? 'text-[var(--color-success)]' : 'text-[var(--color-text-secondary)]'
            }`}
          >
            {toggling ? '…' : p.is_available ? 'متاح للطلب' : 'متوقف'}
          </span>
          <Toggle
            checked={p.is_available}
            onChange={() => onToggleAvailability()}
            disabled={toggling}
            aria-label={p.is_available ? `إيقاف ${p.name}` : `تفعيل ${p.name}`}
          />
        </div>
      )}
    </div>
  );
}
