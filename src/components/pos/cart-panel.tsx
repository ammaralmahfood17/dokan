'use client';

import { useId, useMemo, useState } from 'react';
import { RotateCcw, ShoppingBag, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Product, OrderType } from '@/lib/types';
import { CartLineItem } from './cart-line-item';
import { CheckoutButton } from './checkout-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Money, Num } from '@/components/ui/money';
import { Modal } from '@/components/ui/modal';
import { Segmented } from '@/components/ui/segmented';
import type { PosLine } from './types';

const ORDER_TYPE_OPTIONS: { value: OrderType; label: string }[] = [
  { value: 'drivethru', label: 'سيارة' },
  { value: 'dinein', label: 'طاولة' },
];

/**
 * The cart. Full-height flex column: header (title + count + actions), the
 * scrollable lines (or the empty state), and a footer whose totals never scroll
 * away — on the tablet the footer is the bottom of a sticky column, on the phone
 * it is the bottom of the sheet.
 *
 * Used by the desktop pane AND inside the phone sheet, so it lives once. On a
 * tablet the order type is chosen in the products pane (always visible); inside
 * the phone sheet it is repeated here because the sheet covers that pane.
 */
export function CartPanel({
  lines,
  products,
  currency,
  type,
  onTypeChange,
  notes,
  onNotesChange,
  onClear,
  onRepeat,
  repeatLoading,
  onIncrement,
  onDecrement,
  onRemove,
  onSetQuantity,
  onAddQuantity,
  onSubmit,
  submitting,
  className,
  submitLabel,
  submitHint,
}: {
  lines: PosLine[];
  products: (Product & { option_groups?: { id: string }[] })[];
  currency: string;
  type: OrderType;
  onTypeChange: (t: OrderType) => void;
  notes: string;
  onNotesChange: (v: string) => void;
  onClear: () => void;
  onRepeat: () => void;
  repeatLoading: boolean;
  onIncrement: (key: string) => void;
  onDecrement: (key: string) => void;
  onRemove: (key: string) => void;
  onSetQuantity: (key: string, qty: number) => void;
  /** UX-U13: إضافة كمية دفعة واحدة (+2/+5) */
  onAddQuantity: (key: string, qty: number) => void;
  onSubmit: () => void;
  submitting: boolean;
  className?: string;
  /** Overrides «تأكيد الطلب» — a table order is sent, not paid (see pos-client). */
  submitLabel?: string;
  /** One line above the CTA explaining where the money is collected. */
  submitHint?: string;
}) {
  // CartPanel is mounted TWICE at once (the desktop column and the mobile sheet),
  // so a literal id made `label htmlFor` point at the hidden copy on every screen
  // below 1280px. useId gives each instance its own pair.
  const notesFieldId = useId();
  const thumbnails = useMemo(
    () => new Map(products.map((p) => [p.id, p.image_url])),
    [products]
  );

  const itemCount = lines.reduce((s, l) => s + l.quantity, 0);
  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <section
      className={cn(
        'flex min-h-0 flex-col overflow-hidden ticket-edge rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)]',
        className
      )}
      aria-label="سلة الطلب"
    >
      <header className="shrink-0 border-b border-[var(--color-border)] px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-h3 font-bold text-[var(--color-text)]">السلة</h2>
            <Badge tone="neutral">
              <Num>{itemCount}</Num> قطعة
            </Badge>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onRepeat}
              disabled={repeatLoading}
              aria-label="إعادة آخر طلب"
              title="إعادة آخر طلب"
              className="flex h-12 items-center gap-1.5 rounded-[var(--radius-md)] px-2.5 text-small font-semibold text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-sunken)] hover:text-[var(--color-text)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RotateCcw
                className={cn('h-4 w-4', repeatLoading && 'animate-spin')}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">{repeatLoading ? 'جاري…' : 'آخر طلب'}</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              disabled={!lines.length}
              aria-label="تفريغ السلة"
              className="flex h-12 items-center gap-1.5 rounded-[var(--radius-md)] px-2.5 text-small font-semibold text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-danger-tint)] hover:text-[var(--color-danger)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">تفريغ</span>
            </button>
          </div>
        </div>

        {/* Phone sheet only: the products pane's control is behind the sheet. */}
        <Segmented
          className="mt-3 md:hidden"
          label="نوع الطلب"
          options={ORDER_TYPE_OPTIONS}
          value={type}
          onChange={onTypeChange}
        />
        {/* Tablet/desktop (≥768): the products pane hides its control there, and the
            docked cart column is the only place left to pick طاولة/سيارة. Without this
            instance a cashier on a POS tablet could never reach a dine-in order. */}
        <Segmented
          className="mt-3 hidden md:flex"
          label="نوع الطلب"
          options={ORDER_TYPE_OPTIONS}
          value={type}
          onChange={onTypeChange}
        />
      </header>

      {lines.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center">
          <span
            aria-hidden="true"
            className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-surface-sunken)] text-[var(--color-text-secondary)]"
          >
            <ShoppingBag className="h-5 w-5" strokeWidth={1.5} />
          </span>
          <p className="text-small font-bold text-[var(--color-text)]">السلة فارغة</p>
          <p className="max-w-[220px] text-caption text-[var(--color-text-secondary)]">
            اضغط على أي صنف من القائمة لإضافته للطلب
          </p>
        </div>
      ) : (
        <ul className="min-h-0 flex-1 divide-y divide-[var(--color-border)] overflow-y-auto px-4">
          {lines.map((line) => (
            <CartLineItem
              key={line.key}
              line={line}
              currency={currency}
              thumbnail={thumbnails.get(line.productId)}
              onDecrement={() => onDecrement(line.key)}
              onIncrement={() => onIncrement(line.key)}
              onRemove={() => onRemove(line.key)}
              onSetQuantity={(qty) => onSetQuantity(line.key, qty)}
              onQuickAdd={(qty) => onAddQuantity(line.key, qty)}
            />
          ))}
        </ul>
      )}

      <footer className="shrink-0 space-y-3 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3">
        <div>
          <label htmlFor={notesFieldId} className="mb-1 block text-caption font-semibold text-[var(--color-text-secondary)]">
            ملاحظات
          </label>
          <input
            id={notesFieldId}
            className="input"
            value={notes}
            onChange={(e) => {
              if (e.target.value.length <= 500) onNotesChange(e.target.value);
            }}
            placeholder="اختياري"
            maxLength={500}
          />
        </div>

        {/* Tax/discount rows intentionally omitted: pricing is server-side
            (/api/pos/order recomputes totals); client only shows subtotal. */}
        <div className="flex items-center justify-between text-small">
          <span className="text-[var(--color-text-secondary)]">المجموع الفرعي</span>
          <Money
            amount={subtotal}
            currency={currency}
            className="font-semibold text-[var(--color-text)]"
          />
        </div>
        <div className="flex items-baseline justify-between border-t border-[var(--color-border)] pt-3">
          <span className="text-body font-bold text-[var(--color-text)]">الإجمالي</span>
          <Money
            amount={subtotal}
            currency={currency}
            className="text-h1 font-bold text-[var(--color-text)]"
          />
        </div>

        {submitHint ? (
          <p className="mb-2 text-caption text-[var(--color-text-secondary)]">{submitHint}</p>
        ) : null}

        <CheckoutButton loading={submitting} disabled={!lines.length} onClick={onSubmit}>
          {submitting ? 'جاري الإرسال…' : (submitLabel ?? 'تأكيد الطلب')}
        </CheckoutButton>
      </footer>

      {/* Clear-cart confirmation — a fat-finger on "تفريغ" would wipe a
          whole order; require an explicit confirm (destructive action). */}
      {confirmClear && (
        <Modal title="تفريغ السلة" onClose={() => setConfirmClear(false)}>
          <div className="text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-danger-tint)]">
              <Trash2 className="h-6 w-6 text-[var(--color-danger)]" aria-hidden="true" />
            </div>
            <p className="mb-1 text-small font-bold text-[var(--color-text)]">
              <Num>{itemCount}</Num> قطعة — <Money amount={subtotal} currency={currency} />
            </p>
            <p className="mb-5 text-caption text-[var(--color-text-secondary)]">
              هل أنت متأكد؟ هذا يمسح كل الأصناف من السلة.
            </p>
            <div className="flex gap-2">
              <Button
                variant="danger"
                block
                onClick={() => {
                  onClear();
                  setConfirmClear(false);
                }}
              >
                نعم، افرغ السلة
              </Button>
              <Button variant="secondary" onClick={() => setConfirmClear(false)}>
                إلغاء
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
