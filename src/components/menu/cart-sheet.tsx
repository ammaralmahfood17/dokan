'use client';

// FIX-C-003: Cart sheet — extracted from menu-client.tsx. Renders the
// customer's cart with qty steppers, order notes, total and submit + retry.
import { Minus, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Money, Num } from '@/components/ui/money';
import type { CartLine } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/menu/sheet';
import { normalisePhone } from '@/lib/car-pickup';

export function CartSheet({
  open,
  lines,
  orderingEnabled = true,
  blockedReason = null,
  currency,
  orderNotes,
  onOrderNotesChange,
  guestLabel,
  onGuestLabelChange,
  guestPhone = '',
  onGuestPhoneChange,
  carPlate = '',
  onCarPlateChange,
  carDescription = '',
  onCarDescriptionChange,
  paymentPreference = 'cash',
  onPaymentPreferenceChange,
  pickup = false,
  onQty,
  onRemove,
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
  /** Why checkout is blocked — the QR card used to show even when the store was closed. */
  blockedReason?: 'closed' | 'hours' | 'noToken' | null;
  lines: CartLine[];
  currency: string;
  orderNotes: string;
  onOrderNotesChange: (v: string) => void;
  /** Optional guest name — shown to staff so orders on a shared table stay apart. */
  guestLabel: string;
  onGuestLabelChange: (v: string) => void;
  /**
   * pickup = car pickup (PROD-02b): the name is called at the car; the phone is
   * required, the plate/description help the staff find the car in the lot.
   */
  pickup?: boolean;
  guestPhone?: string;
  onGuestPhoneChange?: (v: string) => void;
  carPlate?: string;
  onCarPlateChange?: (v: string) => void;
  carDescription?: string;
  onCarDescriptionChange?: (v: string) => void;
  paymentPreference?: 'cash' | 'benefitpay';
  onPaymentPreferenceChange?: (v: 'cash' | 'benefitpay') => void;
  onQty: (key: string, delta: number) => void;
  /** Remove a whole line — used at qty 1 instead of silently decrementing to zero. */
  onRemove: (line: CartLine) => void;
  /** Re-open the picker on this line (size, varieties, note, quantity). */
  onEdit: (line: CartLine) => void;
  submitting: boolean;
  orderError: string | null;
  onRetry: () => void;
  onPlaceOrder: () => void;
  onClose: () => void;
}) {
  const total = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  // PROD-02b: on the car path a missing phone disables the submit button.
  const phoneOk = normalisePhone(guestPhone) !== null;
  // The name field is required, so it is empty the moment the sheet opens. Marking it
  // aria-invalid then announced an error before the customer had done anything (critique
  // 2027-01-02, F28) — it is an error only after they touched the field.
  const [nameTouched, setNameTouched] = useState(false);

  return (
    <Sheet onClose={onClose} title="سلتك">
      <ul className="mb-4 space-y-3">
        {lines.map((l) => (
          <li
            key={l.key}
            className="flex items-start justify-between gap-2 border-b border-[var(--color-border)] pb-3"
          >
            <div className="min-w-0">
              <p className="text-small font-bold">{l.productName}</p>
              {l.addons.length > 0 && (
                <p className="text-caption text-[var(--color-text-muted)]">
                  {l.addons.map((a) => a.name).join(' · ')}
                </p>
              )}
              {l.notes && (
                <p className="text-caption text-[var(--color-text-secondary)]">{l.notes}</p>
              )}
              <p className="mt-0.5 text-small font-semibold">
                {l.quantity > 1 ? (
                  <>
                    <Money amount={l.unitPrice * l.quantity} currency={currency} />
                    <span className="ms-1 text-caption font-normal text-[var(--color-text-secondary)]">
                      (<Num>{l.quantity}</Num> × <Money amount={l.unitPrice} currency={currency} />)
                    </span>
                  </>
                ) : (
                  <Money amount={l.unitPrice} currency={currency} />
                )}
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
              {/* At qty 1 the «−» used to delete the line silently, losing the add-ons and
                  the note (critique 2027-01-02, F6). It is an explicit «إزالة» with an undo. */}
              {l.quantity === 1 ? (
                <button
                  type="button"
                  aria-label={`إزالة ${l.productName}`}
                  className="min-h-12 min-w-12 rounded-[var(--radius-md)] border border-[var(--color-border)] text-[var(--color-text-secondary)] transition-colors hover:border-[var(--color-danger)] hover:text-[var(--color-danger)]"
                  onClick={() => onRemove(l)}
                >
                  <Trash2 className="mx-auto h-4 w-4" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  aria-label={`إنقاص كمية ${l.productName}`}
                  className="min-h-12 min-w-12 rounded-[var(--radius-md)] border border-[var(--color-border)] text-sm font-bold transition-colors hover:bg-[var(--color-bg)]"
                  onClick={() => onQty(l.key, -1)}
                >
                  <Minus className="mx-auto h-4 w-4" />
                </button>
              )}
              <span className="flex w-8 items-center justify-center text-small font-bold">
                <Num>{l.quantity}</Num>
              </span>
              <button
                type="button"
                aria-label={`زيادة كمية ${l.productName}`}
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
          اسمك <span className="text-[var(--color-danger)]">*</span>
        </label>
        <input
          id="guest-name"
          className="input"
          required
          aria-required="true"
          aria-invalid={nameTouched && guestLabel.trim().length === 0}
          aria-describedby="guest-name-hint"
          onBlur={() => setNameTouched(true)}
          value={guestLabel}
          onChange={(e) => {
            if (e.target.value.length <= 40) onGuestLabelChange(e.target.value);
          }}
          placeholder="مثال: أحمد"
          maxLength={40}
        />
        {/* The hint is the field's description, and an empty touched field says so out
            loud instead of only disabling the button (critique 2027-01-02, F7). */}
        <p
          id="guest-name-hint"
          className={`hint ${nameTouched && !guestLabel.trim() ? 'text-[var(--color-danger)]' : ''}`}
          role={nameTouched && !guestLabel.trim() ? 'alert' : undefined}
        >
          {nameTouched && !guestLabel.trim()
            ? 'اكتب اسمك — بنادي به طلبك.'
            : pickup
              ? guestLabel.trim()
                ? 'يظهر لطاقم المطعم — بناديك باسمك عند الاستلام'
                : 'مطلوب قبل إرسال الطلب — بناديك باسمك عند الاستلام'
              : guestLabel.trim()
                ? 'يظهر لطاقم المطعم — ينادى به طلبك على الطاولة'
                : 'مطلوب قبل إرسال الطلب — ينادى به طلبك على الطاولة'}
        </p>
      </div>

      {pickup ? (
        <>
          <div className="mb-4">
            <label htmlFor="guest-phone" className="label">
              رقم الجوال <span className="text-[var(--color-danger)]">*</span>
            </label>
            <input
              id="guest-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required
              aria-required="true"
              aria-invalid={guestPhone.trim().length > 0 && !phoneOk}
              value={guestPhone}
              onChange={(e) => {
                if (e.target.value.length <= 20) onGuestPhoneChange?.(e.target.value);
              }}
              placeholder="مثال: 36897959"
              maxLength={20}
              className="input"
            />
            <p className="hint">
              {guestPhone.trim() && !phoneOk
                ? 'أرقام بس — 8 أرقام على الأقل'
                : 'نتصل عليك إذا احتجرنا طلبك عند السيارة'}
            </p>
          </div>

          <div className="mb-4">
            <label htmlFor="car-plate" className="label">
              رقم اللوحة
            </label>
            <input
              id="car-plate"
              className="input"
              value={carPlate}
              onChange={(e) => {
                if (e.target.value.length <= 16) onCarPlateChange?.(e.target.value);
              }}
              placeholder="مثال: 3869 68"
              maxLength={16}
            />
            <p className="hint">اختياري — يساعدنا نلقى سيارتك بسرعة</p>
          </div>

          <div className="mb-4">
            <label htmlFor="car-description" className="label">
              نوع ولون السيارة
            </label>
            <input
              id="car-description"
              className="input"
              value={carDescription}
              onChange={(e) => {
                if (e.target.value.length <= 80) onCarDescriptionChange?.(e.target.value);
              }}
              placeholder="مثال: كامري بيضا"
              maxLength={80}
            />
            <p className="hint">اختياري — نعرفك من بعيد</p>
          </div>

          <fieldset className="mb-4">
            <legend className="label">الدفع المتوقع</legend>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="طريقة الدفع المتوقعة">
              <button
                type="button"
                role="radio"
                aria-checked={paymentPreference === 'cash'}
                onClick={() => onPaymentPreferenceChange?.('cash')}
                className={`btn min-h-[48px] ${paymentPreference === 'cash' ? 'btn-primary' : 'btn-secondary'}`}
              >
                كاش
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={paymentPreference === 'benefitpay'}
                onClick={() => onPaymentPreferenceChange?.('benefitpay')}
                className={`btn min-h-[48px] ${paymentPreference === 'benefitpay' ? 'btn-primary' : 'btn-secondary'}`}
              >
                بنفت باي
              </button>
            </div>
            <p className="hint">ما نخصم شيء الحين — الدفع عند السيارة</p>
          </fieldset>
        </>
      ) : null}

      <div className="mb-4">
        <label htmlFor="order-notes" className="label">ملاحظة</label>
        <input
          id="order-notes"
          className="input"
          value={orderNotes}
          onChange={(e) => {
            if (e.target.value.length <= 500) onOrderNotesChange(e.target.value);
          }}
          placeholder="مثال: عندي حساسية من المكسرات"
          maxLength={500}
        />
        <p className="hint">
          <Num>{orderNotes.length}</Num> / <Num>500</Num>
        </p>
      </div>

      <div className="sticky bottom-0 z-[1] -mx-4 -mb-4 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 pb-4 pt-3">
        {/* D10: the failure belongs INSIDE the sticky bar — below it, a long cart hid the
            message under the fold and the tap looked like nothing happened (critique
            2027-01-02, F4). Retry is secondary: «تأكيد الطلب» stays the one filled button
            (F5). */}
        {orderError && (
          <div
            role="alert"
            className="mb-3 rounded-[var(--radius-md)] border border-[var(--color-danger)] bg-[var(--color-danger-tint)] p-3 text-center"
          >
            <p className="mb-2 text-caption font-semibold text-[var(--color-danger)]">
              {orderError}
            </p>
            <Button block size="sm" variant="secondary" disabled={submitting} onClick={onRetry}>
              إعادة المحاولة
            </Button>
          </div>
        )}
        <div className="mb-3 flex items-center justify-between">
          <span className="font-semibold">الإجمالي</span>
          <Money amount={total} currency={currency} className="text-h3 font-bold" />
        </div>

        {orderingEnabled ? (
          <Button
            block
            disabled={
              submitting || !lines.length || guestLabel.trim().length === 0 || (pickup && !phoneOk)
            }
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
            {blockedReason === 'noToken' ? (
              <>
                <p className="text-sm font-bold">امسح رمز QR الموجود على طاولتك</p>
                <p className="mt-1 text-caption leading-relaxed text-[var(--color-text-secondary)]">
                  تقدر تتصفّح القائمة وتجهّز سلتك الآن — ولإتمام الطلب امسح الرمز الموجود على
                  طاولتك.
                </p>
              </>
            ) : (
              /* Closed / outside hours: the guest already scanned — telling them to scan the
                 QR was the wrong diagnosis (critique 2027-01-02, F3). */
              <>
                <p className="text-sm font-bold">
                  {blockedReason === 'hours' ? 'المتجر مغلق حاليًا' : 'المتجر مسكّر الحين'}
                </p>
                <p className="mt-1 text-caption leading-relaxed text-[var(--color-text-secondary)]">
                  سلتك محفوظة — الطلب يتاح أول ما يفتح المتجر.
                </p>
              </>
            )}
          </div>
        )}
        {orderingEnabled && lines.length > 0 && (guestLabel.trim().length === 0 || (pickup && !phoneOk)) ? (
          <p className="mt-2 text-center text-caption text-[var(--color-text-secondary)]">
            {guestLabel.trim().length === 0
              ? 'اكتب اسمك في الأعلى لإتمام الطلب'
              : 'رقم الجوال مطلوب للاستلام من السيارة'}
          </p>
        ) : null}
      </div>

      <p className="mt-2 text-center text-caption text-[var(--color-text-muted)]">
        الأسعار محدّثة من المطعم — الإجمالي النهائي قبل التأكيد
      </p>
    </Sheet>
  );
}
