'use client';

import { Banknote, CreditCard, Wallet, X } from 'lucide-react';
import { Money } from '@/components/ui/money';
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from './types';

const METHOD_ICONS: Record<PaymentMethod, typeof Banknote> = {
  cash: Banknote,
  card: CreditCard,
  wallet: Wallet,
};

const METHODS: PaymentMethod[] = ['cash', 'card', 'wallet'];

/**
 * The payment step: after «تأكيد الطلب» the cashier picks how the customer
 * paid before the order is sent. A bottom sheet on a phone, a small dialog on
 * a tablet — the three big buttons are the whole decision.
 */
export function PosPaymentSheet({
  total,
  currency,
  onSelect,
  onClose,
}: {
  total: number;
  currency: string;
  onSelect: (method: PaymentMethod) => void;
  onClose: () => void;
}) {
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
      <div className="w-full max-w-md max-h-[85dvh] overflow-y-auto rounded-t-[12px] bg-[var(--color-surface)] p-4 pb-safe-bottom sm:rounded-[var(--radius-md)] animate-slide-up">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold">طريقة الدفع</h3>
          <button type="button" onClick={onClose} className="btn btn-ghost btn-sm" aria-label="إغلاق">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="text-caption text-[var(--color-text-secondary)]">الإجمالي المستحق</p>
        <p className="mb-4 text-h2 font-bold text-[var(--color-text)]">
          <Money amount={total} currency={currency} />
        </p>
        <div className="space-y-2">
          {METHODS.map((m) => {
            const Icon = METHOD_ICONS[m];
            return (
              <button
                key={m}
                type="button"
                onClick={() => onSelect(m)}
                className="flex min-h-[56px] w-full items-center gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 text-body font-bold text-[var(--color-text)] transition-colors hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-tint)]"
              >
                <Icon className="h-5 w-5 text-[var(--color-text-secondary)]" aria-hidden="true" />
                {PAYMENT_METHOD_LABELS[m]}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
