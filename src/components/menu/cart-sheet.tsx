'use client';

// FIX-C-003: Cart sheet — extracted from menu-client.tsx. Renders the
// customer's cart with qty steppers, order notes, total and submit + retry.
import { Minus, Pencil, Plus } from 'lucide-react';
import { Money, Num } from '@/components/ui/money';
import type { CartLine } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/menu/sheet';

export function CartSheet({
  open,
  lines,
  orderingEnabled = true,
  currency,
  orderNotes,
  onOrderNotesChange,
  guestLabel,
  onGuestLabelChange,
  pickup = false,
  onQty,
  onEdit,
  submitting,
  orderError,
  onRetry,
  onPlaceOrder,
  onClose,
}: {
  open: boolean;
  /**
   * False when the customer's URL carries no valid table scan token and the server is
   * enforcing it (audit T2 #1). Browsing the cart stays allowed; only checkout is gated,
   * and the gate explains what to do instead of showing a dead button.
   */
  orderingEnabled?: boolean;
  lines: CartLine[];
  currency: string;
  orderNotes: string;
  onOrderNotesChange: (v: string) => void;
  /** Optional guest name — shown to staff so orders on a shared table stay apart. */
  guestLabel: string;
  onGuestLabelChange: (v: string) => void;
  /** pickup = no table; the name is called at the counter. */
  pickup?: boolean;
  onQty: (key: string, delta: number) => void;
  /** Re-open the picker on this line (size, varieties, note, quantity). */
  onEdit: (line: CartLine) => void;
  submitting: boolean;
  orderError: string | null;
  onRetry: () => void;
  onPlaceOrder: () => void;
  onClose: () => void;
}) {
  const total = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);

  return (
    <Sheet onClose={onClose} title="سلتك">
      <ul className="mb-4 space-y-3">
        {lines.map((l) => (
          <li
            key={l.key}
            className="flex items-start justify-between gap-2 border-b border-[var(--color-border)] pb-3"
          >
            <div className="min-w-0">
              <p className="text-sm font-bold">{l.productName}</p>
              {l.addons.length > 0 && (
                <p className="text-xs text-[var(--color-text-muted)]">
                  {l.addons.map((a) => a.name).join(' · ')}
                </p>
              )}
              {l.notes && (
                <p className="text-xs text-[var(--color-text-secondary)]">{l.notes}</p>
              )}
              <p className="mt-0.5 text-small font-semibold">
                <Money amount={l.unitPrice} currency={currency} />
              </p>
              <button
                type="button"
                onClick={() => onEdit(l)}
                className="mt-1 inline-flex min-h-12 items-center gap-1 text-caption font-bold text-[var(--color-primary)]"
              >
                <Pencil className="h-3 w-3" />
                تعديل
              </button>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="إنقاص الكمية"
                className="min-h-12 min-w-12 rounded-[var(--radius-md)] border border-[var(--color-border)] text-sm font-bold transition-colors hover:bg-[var(--color-bg)]"
                onClick={() => onQty(l.key, -1)}
              >
                <Minus className="mx-auto h-4 w-4" />
              </button>
              <span className="flex w-8 items-center justify-center text-small font-bold">
                <Num>{l.quantity}</Num>
              </span>
              <button
                type="button"
                aria-label="زيادة الكمية"
                className="min-h-12 min-w-12 rounded-[var(--radius-md)] border border-[var(--color-border)] text-sm font-bold transition-colors hover:bg-[var(--color-bg)]"
                onClick={() => onQty(l.key, 1)}
              >
                <Plus className="mx-auto h-4 w-4" />
              </button>
            </div>
          </li>
        ))}
      </ul>

      <div className="mb-4">
        <label htmlFor="guest-name" className="label">
          اسمك{' '}
          {pickup ? <span className="text-[var(--color-danger)]">*</span> : null}
        </label>
        <input
          id="guest-name"
          className="input"
          required={pickup}
          aria-required={pickup}
          aria-invalid={pickup && guestLabel.trim().length === 0}
          value={guestLabel}
          onChange={(e) => {
            if (e.target.value.length <= 40) onGuestLabelChange(e.target.value);
          }}
          placeholder="مثال: أحمد"
          maxLength={40}
        />
        <p className="hint">
          {pickup
            ? guestLabel.trim()
              ? 'يظهر لطاقم المطعم — بناديك باسمك عند الاستلام'
              : 'مطلوب قبل إرسال الطلب — بناديك باسمك عند الاستلام'
            : guestLabel.trim()
              ? 'يظهر لطاقم المطعم — ينادى به طلبك على الطاولة'
              : 'اختياري — ننادي طلبك برقم الطاولة'}
        </p>
      </div>

      <div className="mb-4">
        <label htmlFor="order-notes" className="label">ملاحظة</label>
        <input
          id="order-notes"
          className="input"
          value={orderNotes}
          onChange={(e) => {
            if (e.target.value.length <= 500) onOrderNotesChange(e.target.value);
          }}
          placeholder="مثال: تحساسية من المكسرات"
          maxLength={500}
        />
        <p className="hint">
          <Num>{orderNotes.length}</Num> / <Num>500</Num>
        </p>
      </div>

      <div className="mb-4 flex items-center justify-between">
        <span className="font-semibold">الإجمالي</span>
        <Money amount={total} currency={currency} className="text-h3 font-bold" />
      </div>

      {orderingEnabled ? (
        <Button
          block
          disabled={submitting || !lines.length || guestLabel.trim().length === 0}
          onClick={onPlaceOrder}
          className="min-h-[52px]"
        >
          {submitting ? (
            <span className="flex items-center gap-2">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent motion-reduce:hidden" />
              جاري الإرسال…
            </span>
          ) : (
            'تأكيد الطلب'
          )}
        </Button>
      ) : (
        /* Audit T2 #1: ordering requires the table's scan token. The customer reached this
           menu without scanning (or with a stale link), so tell them exactly what to do
           rather than failing at the server with a 403. */
        <div className="rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-4 text-center">
          <p className="text-sm font-bold">امسح رمز QR الموجود على طاولتك</p>
          <p className="mt-1 text-caption leading-relaxed text-[var(--color-text-secondary)]">
            تقدر تتصفّح القائمة وتجهّز سلتك الآن — ولإتمام الطلب امسح الرمز الموجود على طاولتك.
          </p>
        </div>
      )}

      {/* D10: retry — persistent error with a one-tap retry button */}
      {orderError && (
        <div
          role="alert"
          className="mt-3 rounded-[var(--radius-md)] border border-[var(--color-danger)] bg-[var(--color-danger-tint)] p-3 text-center"
        >
          <p className="mb-2 text-caption font-semibold text-[var(--color-danger)]">
            {orderError}
          </p>
          <Button block size="sm" variant="danger" disabled={submitting} onClick={onRetry}>
            إعادة المحاولة
          </Button>
        </div>
      )}

      <p className="mt-2 text-center text-caption text-[var(--color-text-muted)]">
        الأسعار محدّثة من المطعم — الإجمالي النهائي قبل التأكيد
      </p>
    </Sheet>
  );
}
