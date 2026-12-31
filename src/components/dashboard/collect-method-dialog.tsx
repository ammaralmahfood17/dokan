'use client';

import { useState } from 'react';
import { Banknote, Smartphone } from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';

export type CollectMethod = 'cash' | 'benefitpay';

/**
 * «كيف دفع الزبون؟» — asked at the moment money is collected, because a Z-report
 * can only split cash from BenefitPay if the method is recorded WHEN the payment
 * happens. Before this, collection set paid_at only, so the report showed a hole
 * (measured on production: 4.800 BHD collected, cash + benefitpay = 0.000).
 *
 * PROD-03 (2026-12-31): when the caller passes `allowTender` (a whole table
 * session in cash), choosing كاش opens a second step: «المبلغ المستلم» prefilled
 * with the amount due, live change, and «تحصيل» disabled until the given amount
 * covers it. The server repeats the check (SHORT_TENDER) — this is only the UI.
 */
export function CollectMethodDialog({
  total,
  totalAmount,
  allowTender = false,
  busy,
  onPick,
  onClose,
}: {
  total: string;
  totalAmount?: number;
  allowTender?: boolean;
  busy: boolean;
  onPick: (method: CollectMethod, tendered?: number) => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<'method' | 'cash'>('method');
  const [tendered, setTendered] = useState('');

  const due = totalAmount ?? 0;
  const given = Number(tendered.replace(',', '.'));
  const valid = Number.isFinite(given) && given >= due;
  const change = valid ? round3(given - due) : 0;

  function startCash() {
    setTendered(due > 0 ? String(round3(due)) : '');
    setStep('cash');
  }

  if (step === 'cash') {
    return (
      <Modal title="المبلغ المستلم" onClose={onClose}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) onPick('cash', round3(given));
          }}
        >
          <p className="mb-3 text-small text-[var(--color-text-secondary)]">
            المستحق <span className="font-bold text-[var(--color-text)]">{total}</span> — اكتب المبلغ
            اللي عطاك الزبون لحساب الباقي.
          </p>
          <label htmlFor="collect-tendered" className="mb-1 block text-caption font-semibold">
            المبلغ المستلم
          </label>
          <input
            id="collect-tendered"
            type="number"
            inputMode="decimal"
            step="0.001"
            min="0"
            autoFocus
            value={tendered}
            onChange={(e) => setTendered(e.target.value)}
            className="input min-h-11 w-full"
          />
          <p
            className={`mt-2 text-caption ${valid ? 'text-[var(--color-text-secondary)]' : 'text-[var(--color-danger)]'}`}
            role="status"
            aria-live="polite"
          >
            {tendered === ''
              ? 'اكتب المبلغ المستلم'
              : valid
                ? `الباقي للزبون: ${change}`
                : `المبلغ أقل من المستحق (${total})`}
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <Button type="submit" disabled={!valid || busy} className="min-h-[52px]">
              تحصيل
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => setStep('method')}
              className="min-h-[48px]"
            >
              رجوع
            </Button>
          </div>
        </form>
      </Modal>
    );
  }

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
          onClick={() => (allowTender ? startCash() : onPick('cash'))}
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

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
