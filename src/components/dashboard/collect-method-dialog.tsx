'use client';

import { Banknote, Smartphone } from 'lucide-react';
import { Modal } from '@/components/ui/modal';

export type CollectMethod = 'cash' | 'benefitpay';

/**
 * «كيف دفع الزبون؟» — asked at the moment money is collected, because a Z-report
 * can only split cash from BenefitPay if the method is recorded WHEN the payment
 * happens. Before this, collection set paid_at only, so the report showed a hole
 * (measured on production: 4.800 BHD collected, cash + benefitpay = 0.000).
 */
export function CollectMethodDialog({
  total,
  busy,
  onPick,
  onClose,
}: {
  total: string;
  busy: boolean;
  onPick: (method: CollectMethod) => void;
  onClose: () => void;
}) {
  return (
    <Modal title="تحصيل المبلغ" onClose={onClose}>
      <p className="mb-3 text-small text-[var(--color-text-secondary)]">
        المبلغ المستحق <span className="font-bold text-[var(--color-text)]">{total}</span> — كيف دفع
        الزبون؟ الاختيار يُسجَّل في تقرير نهاية اليوم.
      </p>
      <div className="grid grid-cols-1 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => onPick('cash')}
          className="btn btn-secondary min-h-[52px] justify-start gap-2 disabled:opacity-45"
        >
          <Banknote className="h-5 w-5" aria-hidden="true" />
          كاش
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onPick('benefitpay')}
          className="btn btn-secondary min-h-[52px] justify-start gap-2 disabled:opacity-45"
        >
          <Smartphone className="h-5 w-5" aria-hidden="true" />
          بنفت باي
        </button>
      </div>
    </Modal>
  );
}
