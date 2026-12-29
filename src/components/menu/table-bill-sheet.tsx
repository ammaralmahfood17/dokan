'use client';

import { ReceiptText } from 'lucide-react';
import { Sheet } from './sheet';
import { formatMoney } from '@/lib/utils';
import type { BillSummary } from '@/lib/table-bill';

/**
 * «فاتورتك» — the bill the shop has ACCEPTED, shown to the guest.
 *
 * It only exists after a staff member accepts the «طلب فاتورة» (see
 * /api/public/service-request-status): the request is a question, this sheet is
 * the answer. Paying still happens at the counter, so the last line tells the
 * guest that instead of offering a payment control this screen cannot honour.
 */
export function TableBillSheet({
  bill,
  tableNumber,
  onClose,
}: {
  bill: BillSummary & { currency: string };
  tableNumber: number | null;
  onClose: () => void;
}) {
  const currency = bill.currency;
  const items = bill.lines;

  return (
    <Sheet title="فاتورتك" onClose={onClose}>
      <div className="pb-2">
        <div className="mb-3 flex items-center gap-2 text-caption text-[var(--color-text-secondary)]">
          <ReceiptText className="h-4 w-4" aria-hidden="true" />
          {tableNumber === null ? 'طلبك' : <span>طاولة <span dir="ltr">{tableNumber}</span></span>}
          <span aria-hidden="true">·</span>
          <span>{bill.orderCount} طلب</span>
        </div>

        {items.length === 0 ? (
          <p className="py-6 text-center text-small text-[var(--color-text-secondary)]">
            ما فيه أصناف على هذي الطاولة
          </p>
        ) : (
          <ul className="divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
            {items.map((line) => (
              <li
                key={`${line.name}-${line.unitPrice}`}
                className="flex items-start justify-between gap-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-small font-semibold text-[var(--color-text)]">{line.name}</p>
                  <p className="text-caption text-[var(--color-text-secondary)]">
                    <span dir="ltr">{line.quantity}</span> × <span dir="ltr">{formatMoney(line.unitPrice, currency)}</span>
                  </p>
                </div>
                <p className="shrink-0 text-small font-bold tabular-nums text-[var(--color-text)]" dir="ltr">
                  {formatMoney(line.total, currency)}
                </p>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-3 space-y-1.5">
          <div className="flex items-center justify-between text-label font-bold text-[var(--color-text)]">
            <span>الإجمالي</span>
            <span dir="ltr">{formatMoney(bill.total, currency)}</span>
          </div>
          {bill.unpaid > 0 && bill.unpaid !== bill.total ? (
            <div className="flex items-center justify-between text-caption text-[var(--color-text-secondary)]">
              <span>المتبقي عليك</span>
              <span dir="ltr">{formatMoney(bill.unpaid, currency)}</span>
            </div>
          ) : null}
        </div>

        <p className="mt-4 rounded-[var(--radius-md)] bg-[var(--color-primary-tint)] px-3 py-2.5 text-caption font-semibold text-[var(--color-text)]">
          الموظف مقبل عليك بالفاتورة — الدفع عند الكاشير.
        </p>

        <button type="button" onClick={onClose} className="btn btn-secondary mt-3 w-full">
          إغلاق
        </button>
      </div>
    </Sheet>
  );
}
