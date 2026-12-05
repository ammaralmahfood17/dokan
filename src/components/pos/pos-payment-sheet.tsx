'use client';

import { useState } from 'react';
import { ArrowRight, Banknote, Smartphone, X } from 'lucide-react';
import { Money } from '@/components/ui/money';
import { currencyDecimals, money } from '@/lib/utils';
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from './types';

const METHOD_ICONS: Record<PaymentMethod, typeof Banknote> = {
  cash: Banknote,
  benefitpay: Smartphone,
};

const METHODS: PaymentMethod[] = ['cash', 'benefitpay'];

// F4 (audit 2026-11-30): Bahraini quick tenders — one tap instead of typing the note.
const QUICK_TENDERS = [0.5, 1, 5, 10, 20];

/**
 * The payment step: after «تأكيد الطلب» the cashier picks how the customer
 * paid before the order is sent. A bottom sheet on a phone, a small dialog on
 * a tablet. Cash opens the change calculator (F4); BenefitPay sends at once.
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
  onSelect: (method: PaymentMethod, cashTendered?: number) => void;
  onClose: () => void;
}) {
  const [cashTender, setCashTender] = useState<string>('');
  const [showCash, setShowCash] = useState(false);

  // BHD is 3-decimal, SAR/AED/QAR are 2 — the sheet used to hardcode 3 and show
  // a phantom third decimal (and an over-precise quick tender) in 2-decimal stores.
  const decimals = currencyDecimals(currency);
  const tendered = Number.parseFloat(cashTender);
  const change = Number.isFinite(tendered) ? money(tendered - total, decimals) : null;
  const canConfirmCash = change !== null && change >= 0;

  function pickCash() {
    setCashTender(String(total));
    setShowCash(true);
  }

  return (
    <div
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
          <h3 className="text-sm font-bold">{showCash ? 'الدفع النقدي' : 'طريقة الدفع'}</h3>
          <button type="button" onClick={onClose} className="btn btn-ghost btn-sm" aria-label="إغلاق">
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-caption text-[var(--color-text-secondary)]">الإجمالي المستحق</p>
        <p className="mb-4 text-h2 font-bold text-[var(--color-text)]">
          <Money amount={total} currency={currency} />
        </p>

        {!showCash ? (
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
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label htmlFor="cash-tendered" className="mb-1 block text-caption font-semibold text-[var(--color-text-secondary)]">
                المبلغ المستلم من الزبون
              </label>
              <input
                id="cash-tendered"
                type="text"
                inputMode="decimal"
                dir="ltr"
                autoFocus
                value={cashTender}
                onChange={(e) => setCashTender(e.target.value.replace(/[^0-9.]/g, ''))}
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
                  className="min-h-10 rounded-full border border-[var(--color-border-strong)] px-3 text-label font-semibold tabular-nums text-[var(--color-text)] hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-tint)]"
                  dir="ltr"
                >
                  {d % 1 === 0 ? d : d.toFixed(decimals)}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setCashTender(total.toFixed(decimals))}
                className="min-h-10 rounded-full border border-[var(--color-primary)] px-3 text-label font-semibold text-[var(--color-primary)] hover:bg-[var(--color-primary-tint)]"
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
      </div>
    </div>
  );
}
