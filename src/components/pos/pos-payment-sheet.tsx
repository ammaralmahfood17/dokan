'use client';

import { useRef, useState } from 'react';
import { ArrowRight, Banknote, Plus, Smartphone, Split, Trash2, X } from 'lucide-react';
import { Money } from '@/components/ui/money';
import { currencyDecimals, money } from '@/lib/utils';
import { PAYMENT_METHOD_LABELS, type PaymentMethod, type PaymentTender } from './types';
import { normaliseMoneyInput } from '@/lib/money-input';
import { useDialogA11y } from '@/lib/use-dialog-a11y';

const METHOD_ICONS: Record<PaymentMethod, typeof Banknote> = {
  cash: Banknote,
  benefitpay: Smartphone,
};

const METHODS: PaymentMethod[] = ['cash', 'benefitpay'];

// F4 (audit 2026-11-30): Bahraini quick tenders — one tap instead of typing the note.
const QUICK_TENDERS = [0.5, 1, 5, 10, 20];

type Mode = 'choose' | 'cash' | 'split';

type SplitRow = { method: PaymentMethod; amount: string };




/**
 * The payment step: after «تأكيد الطلب» the cashier picks how the customer
 * paid before the order is sent. A bottom sheet on a phone, a small dialog on
 * a tablet. Cash opens the change calculator (F4); BenefitPay sends at once.
 *
 * Phase 0 adds «دفع مقسّم»: 0.300 cash + 1.200 BenefitPay is the normal Bahraini
 * sale, and a table bill can be spread over three cards. The sheet only collects
 * the tenders — the SERVER re-checks the sum against its own priced total, so a
 * stale cart here cannot settle a short bill.
 */
export function PosPaymentSheet({
  total,
  currency,
  busy = false,
  onSelect,
  onClose,
}: {
  total: number;
  currency: string;
  /** True while the sale is being submitted — every button must be inert. */
  busy?: boolean;
  onSelect: (method: PaymentMethod, cashTendered?: number, payments?: PaymentTender[]) => void;
  onClose: () => void;
}) {
  // Audit 2026-12-27 §13: Escape and the focus trap live in one hook, on the document, so
  // they work before anything inside the sheet has been focused.
  const sheetRef = useRef<HTMLDivElement>(null);
  useDialogA11y(sheetRef, onClose);

  const [mode, setMode] = useState<Mode>('choose');
  const [cashTender, setCashTender] = useState<string>('');
  const [rows, setRows] = useState<SplitRow[]>([
    { method: 'cash', amount: '' },
    { method: 'benefitpay', amount: '' },
  ]);

  // BHD is 3-decimal, SAR/AED/QAR are 2 — the sheet used to hardcode 3 and show
  // a phantom third decimal (and an over-precise quick tender) in 2-decimal stores.
  const decimals = currencyDecimals(currency);
  const tendered = Number.parseFloat(cashTender);
  const change = Number.isFinite(tendered) ? money(tendered - total, decimals) : null;
  const canConfirmCash = change !== null && change >= 0;

  const splitAmounts = rows.map((r) => (Number.isFinite(Number.parseFloat(r.amount)) ? Number.parseFloat(r.amount) : 0));
  const splitPaid = splitAmounts.reduce((sum, a) => sum + a, 0);
  const remaining = money(total - splitPaid, decimals);
  const splitHasCash = rows.some((r, i) => r.method === 'cash' && splitAmounts[i] > 0);
  const splitAmountsValid = splitAmounts.every((a) => a > 0) && splitRowsFilled(rows);
  // A card terminal cannot give change back: overpayment is only payable in cash.
  const splitCanConfirm =
    splitAmountsValid && (remaining <= 0 ? splitHasCash && splitPaid - total <= cashPortion(rows, splitAmounts) : false);

  function splitRowsFilled(list: SplitRow[]) {
    return list.every((r) => Number.parseFloat(r.amount) > 0);
  }

  function cashPortion(list: SplitRow[], amounts: number[]) {
    return list.reduce((sum, r, i) => (r.method === 'cash' ? sum + amounts[i] : sum), 0);
  }

  function pickCash() {
    setCashTender(String(total));
    setMode('cash');
  }

  function confirmSplit() {
    onSelect(
      splitHasCash && remaining < 0 ? 'cash' : 'benefitpay',
      undefined,
      rows.map((r, i) => ({ method: r.method, amount: splitAmounts[i] }))
    );
  }

  return (
    <div
      ref={sheetRef}
      tabIndex={-1}
      className="fixed inset-0 z-[var(--z-modal)] flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="طريقة الدفع"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[85dvh] overflow-y-auto rounded-t-[var(--radius-lg)] bg-[var(--color-surface)] p-4 pb-safe-bottom sm:rounded-[var(--radius-md)] animate-slide-up">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold">
            {mode === 'cash' ? 'الدفع النقدي' : mode === 'split' ? 'دفع مقسّم' : 'طريقة الدفع'}
          </h3>
          <button type="button" onClick={onClose} className="btn btn-ghost btn-sm" aria-label="إغلاق">
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-caption text-[var(--color-text-secondary)]">الإجمالي المستحق</p>
        <p className="mb-4 text-h2 font-bold text-[var(--color-text)]">
          <Money amount={total} currency={currency} />
        </p>

        {mode === 'choose' && (
          <div className="space-y-2">
            {METHODS.map((m) => {
              const Icon = METHOD_ICONS[m];
              return (
                <button
                  key={m}
                  type="button"
                  disabled={busy}
                  onClick={() => (m === 'cash' ? pickCash() : onSelect('benefitpay'))}
                  className="flex min-h-[56px] w-full items-center gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 text-body font-bold text-[var(--color-text)] transition-colors hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-tint)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Icon className="h-5 w-5 text-[var(--color-text-secondary)]" aria-hidden="true" />
                  {PAYMENT_METHOD_LABELS[m]}
                </button>
              );
            })}
            <button
              type="button"
              disabled={busy}
              onClick={() => setMode('split')}
              className="flex min-h-[56px] w-full items-center gap-3 rounded-[var(--radius-md)] border border-dashed border-[var(--color-border-strong)] px-4 text-body font-bold text-[var(--color-text)] transition-colors hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-tint)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Split className="h-5 w-5 text-[var(--color-text-secondary)]" aria-hidden="true" />
              دفع مقسّم على أكثر من طريقة
            </button>
          </div>
        )}

        {mode === 'cash' && (
          <div className="space-y-3">
            <div>
              <label htmlFor="cash-tendered" className="mb-1 block text-caption font-semibold text-[var(--color-text-secondary)]">
                المبلغ المستلم من الزبون
              </label>
              <input
                id="cash-tendered"
                type="text"
                inputMode="decimal"
                maxLength={12}
                dir="ltr"
                autoFocus
                value={cashTender}
                onChange={(e) => setCashTender(normaliseMoneyInput(e.target.value, decimals))}
                className="input w-full text-h2 font-bold tabular-nums"
                placeholder={`0.${'0'.repeat(decimals)}`}
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_TENDERS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setCashTender(d.toFixed(decimals))}
                  className="min-h-12 rounded-full border border-[var(--color-border-strong)] px-3 text-label font-semibold tabular-nums text-[var(--color-text)] hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-tint)]"
                  dir="ltr"
                >
                  {d % 1 === 0 ? d : d.toFixed(decimals)}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setCashTender(total.toFixed(decimals))}
                className="min-h-12 rounded-full border border-[var(--color-primary)] px-3 text-label font-semibold text-[var(--color-primary)] hover:bg-[var(--color-primary-tint)]"
              >
                مطابق تمامًا
              </button>
            </div>

            <div className="flex items-center justify-between rounded-[var(--radius-md)] bg-[var(--color-surface-sunken)] px-3 py-2.5">
              <span className="text-caption font-semibold text-[var(--color-text-secondary)]">الباقي للزبون</span>
              <span
                className={`text-body font-bold tabular-nums ${change !== null && change < 0 ? 'text-[var(--color-danger)]' : 'text-[var(--color-success)]'}`}
                dir="ltr"
              >
                {change === null ? '—' : `${change >= 0 ? '' : '−'}${Math.abs(change).toFixed(decimals)}`}
              </span>
            </div>

            <button
              type="button"
              disabled={!canConfirmCash || busy}
              onClick={() => onSelect('cash', tendered)}
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-4 text-body font-bold text-white transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              تأكيد الدفع النقدي
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {mode === 'split' && (
          <div className="space-y-3">
            {rows.map((row, i) => {
              const Icon = METHOD_ICONS[row.method];
              return (
                <div key={i} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setRows((prev) =>
                        prev.map((r, j) => (j === i ? { ...r, method: r.method === 'cash' ? 'benefitpay' : 'cash' } : r))
                      )
                    }
                    className="flex min-h-12 min-w-[104px] items-center justify-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--color-border-strong)] px-2 text-label font-semibold text-[var(--color-text)] hover:border-[var(--color-primary)]"
                    aria-label={`تغيير طريقة الدفعة ${i + 1} — الآن ${PAYMENT_METHOD_LABELS[row.method]}`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {PAYMENT_METHOD_LABELS[row.method]}
                  </button>
                  <input
                    type="text"
                    inputMode="decimal"
                    maxLength={12}
                    dir="ltr"
                    value={row.amount}
                    onChange={(e) =>
                      setRows((prev) =>
                        prev.map((r, j) =>
                          j === i ? { ...r, amount: normaliseMoneyInput(e.target.value, decimals) } : r
                        )
                      )
                    }
                    className="input min-h-12 flex-1 text-body font-bold tabular-nums"
                    placeholder={`0.${'0'.repeat(decimals)}`}
                    aria-label={`مبلغ الدفعة ${i + 1}`}
                  />
                  <button
                    type="button"
                    onClick={() => setRows((prev) => prev.filter((_, j) => j !== i))}
                    disabled={rows.length <= 1}
                    className="flex h-12 w-12 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-sunken)] disabled:opacity-30"
                    aria-label={`حذف الدفعة ${i + 1}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}

            {rows.length < 6 && (
              <button
                type="button"
                onClick={() => setRows((prev) => [...prev, { method: 'benefitpay', amount: '' }])}
                className="flex min-h-12 w-full items-center justify-center gap-1.5 rounded-[var(--radius-md)] border border-dashed border-[var(--color-border-strong)] text-label font-semibold text-[var(--color-text-secondary)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
              >
                <Plus className="h-4 w-4" />
                إضافة دفعة
              </button>
            )}

            <div className="flex items-center justify-between rounded-[var(--radius-md)] bg-[var(--color-surface-sunken)] px-3 py-2.5">
              <span className="text-caption font-semibold text-[var(--color-text-secondary)]">
                {remaining > 0 ? 'المتبقي على الزبون' : 'الباقي للزبون'}
              </span>
              <span
                className={`text-body font-bold tabular-nums ${remaining > 0 ? 'text-[var(--color-danger)]' : 'text-[var(--color-success)]'}`}
                dir="ltr"
              >
                {Math.abs(remaining).toFixed(decimals)}
              </span>
            </div>

            {remaining < 0 && !splitHasCash && (
              <p className="text-caption text-[var(--color-danger)]">
                البطاقة لا تُرجع باقياً — أضف دفعة نقدية أو عدّل المبلغ.
              </p>
            )}

            <button
              type="button"
              disabled={!splitCanConfirm || busy}
              onClick={confirmSplit}
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-4 text-body font-bold text-white transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              تأكيد الدفع المقسّم
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setMode('choose')}
              className="min-h-12 w-full text-caption font-semibold text-[var(--color-text-secondary)]"
            >
              رجوع
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
