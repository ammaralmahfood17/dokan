import { Minus, Plus, Trash2, UtensilsCrossed } from 'lucide-react';
import { Money, Num } from '@/components/ui/money';
import type { PosLine } from './types';

/**
 * One cart line: thumbnail, name (+ addons), qty stepper (+/-), line total,
 * remove. Every control is ≥44px — the cashier is on glass, often with wet
 * hands, and a 32px minus is a mis-tap that changes the bill.
 *
 * v2.0: the fork-and-knife emoji placeholder is a Lucide glyph now, money goes
 * through `Money` (one currency, once), and quantities sit in `Num` so the
 * bidi algorithm cannot reorder «5×» next to Arabic.
 */
export function CartLineItem({
  line,
  currency,
  thumbnail,
  onDecrement,
  onIncrement,
  onRemove,
  onSetQuantity,
  onQuickAdd,
}: {
  line: PosLine;
  currency: string;
  thumbnail?: string | null;
  onDecrement: () => void;
  onIncrement: () => void;
  onRemove: () => void;
  onSetQuantity?: (qty: number) => void;
  /** UX-U13: إضافة كمية دفعة واحدة (+2/+5) */
  onQuickAdd?: (qty: number) => void;
}) {
  return (
    <li data-pos-line className="flex items-start gap-3 py-3">
      {thumbnail ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={thumbnail}
          alt=""
          className="mt-0.5 h-11 w-11 shrink-0 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-sunken)] object-cover"
        />
      ) : (
        <span
          aria-hidden="true"
          className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-surface-sunken)] text-[var(--color-text-secondary)]"
        >
          <UtensilsCrossed className="h-5 w-5" strokeWidth={1.5} />
        </span>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-small font-semibold text-[var(--color-text)]">
              {line.productName}
            </p>
            {line.addonLabels.length > 0 && (
              <p className="mt-0.5 truncate text-caption text-[var(--color-text-secondary)]">
                {line.addonLabels.join(' · ')}
              </p>
            )}
          </div>
          <Money
            amount={line.unitPrice * line.quantity}
            currency={currency}
            className="shrink-0 text-small font-semibold text-[var(--color-text)]"
          />
        </div>

        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex items-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] p-0.5">
            <button
              type="button"
              onClick={onDecrement}
              aria-label={`تقليل كمية ${line.productName}`}
              className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-sunken)] hover:text-[var(--color-text)]"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            {onSetQuantity ? (
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={999}
                value={line.quantity}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n) && n >= 1 && n <= 999) onSetQuantity(Math.floor(n));
                }}
                aria-label={`كمية ${line.productName}`}
                className="w-12 border-0 bg-transparent text-center text-small font-bold text-[var(--color-text)] tabular-nums"
              />
            ) : (
              <span
                className="w-9 text-center text-small font-bold tabular-nums text-[var(--color-text)]"
                aria-live="polite"
              >
                <Num>{line.quantity}</Num>
              </span>
            )}
            <button
              type="button"
              onClick={onIncrement}
              aria-label={`زيادة كمية ${line.productName}`}
              className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-sunken)] hover:text-[var(--color-text)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* UX-U13: كميات سريعة — الكاشير يضيف 2/5 بلمسة واحدة بدل التكرار */}
          {onQuickAdd && (
            <div className="flex items-center gap-1">
              {[2, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onQuickAdd(n)}
                  aria-label={`أضف ${n} إلى كمية ${line.productName}`}
                  className="flex h-11 min-w-11 items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border-strong)] px-2 text-caption font-bold text-[var(--color-text-secondary)] transition-colors hover:border-[var(--color-ink)] hover:text-[var(--color-text)] active:bg-[var(--color-surface-sunken)]"
                >
                  <Num>+{n}</Num>
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={onRemove}
            aria-label={`حذف ${line.productName} من السلة`}
            className="flex h-11 w-11 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-danger-tint)] hover:text-[var(--color-danger)]"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </li>
  );
}
