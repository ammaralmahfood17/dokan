'use client';

import { useState } from 'react';
import { Check, Copy, ReceiptText, Wallet } from 'lucide-react';
import { Sheet } from './sheet';
import { formatMoney } from '@/lib/utils';
import { formatIban } from '@/lib/benefitpay';
import type { BillSummary } from '@/lib/table-bill';

/**
 * «فاتورتك» — the bill the shop ACCEPTED, shown to the guest.
 *
 * It only exists after a staff member accepts the «طلب فاتورة» (see
 * /api/public/service-request-status): the request is a question, this sheet is
 * the answer.
 *
 * Paying from this screen means a TRANSFER, so the sheet carries the account it
 * goes to and a copy button per value. The IBAN arrives already validated by the
 * server — a mistyped IBAN sends money to a stranger, so the check is not done
 * in the browser. The amount is copyable too, so nobody re-types it off a
 * screenshot.
 */
type Bill = BillSummary & {
  currency: string;
  tableNumber: number | null;
  iban: string | null;
};

export function TableBillSheet({
  bill,
  tableNumber,
  onClose,
  projectSlug,
  tableSlug,
  tableToken,
}: {
  bill: Bill;
  tableNumber: number | null;
  onClose: () => void;
  /** PROD-04 — «أرسلت التحويل» posts the claim with the table's scan token. */
  projectSlug?: string;
  tableSlug?: string;
  tableToken?: string | null;
}) {
  const currency = bill.currency;
  const items = bill.lines;
  const [copied, setCopied] = useState<'iban' | 'amount' | null>(null);
  // PROD-04: the guest told us he sent the transfer. The server records only the
  // claim — no money changes state; the staff confirm at the table.
  const [claimState, setClaimState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [claimError, setClaimError] = useState<string | null>(null);

  async function claimTransfer() {
    if (!projectSlug || !tableSlug || claimState === 'busy' || claimState === 'done') return;
    setClaimState('busy');
    setClaimError(null);
    try {
      const res = await fetch('/api/public/payment-claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectSlug, tableSlug, tableToken: tableToken ?? '' }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        setClaimState('error');
        setClaimError(data?.error ?? 'ما قدرنا نرسل الإشعار — قل للموظف');
        return;
      }
      setClaimState('done');
    } catch {
      setClaimState('error');
      setClaimError('تعذّر الاتصال — جرّب مرة ثانية');
    }
  }
  const payable = bill.unpaid > 0 ? bill.unpaid : bill.total;

  async function copy(value: string, what: 'iban' | 'amount') {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Older in-app browsers refuse the async clipboard; the textarea trick is
      // the only thing that still works there, and a failed copy must not throw.
      const field = document.createElement('textarea');
      field.value = value;
      field.setAttribute('readonly', '');
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.appendChild(field);
      field.select();
      try {
        document.execCommand('copy');
      } catch {
        // nothing left to try — the value is on screen and selectable
      }
      field.remove();
    }
    setCopied(what);
    window.setTimeout(() => setCopied(null), 2000);
  }

  return (
    <Sheet title="فاتورتك" onClose={onClose}>
      <div className="pb-2">
        <div className="mb-3 flex items-center gap-2 text-caption text-[var(--color-text-secondary)]">
          <ReceiptText className="h-4 w-4" aria-hidden="true" />
          {tableNumber === null ? 'طلبك' : <span>طاولة <span dir="ltr">{tableNumber}</span></span>}
          <span aria-hidden="true">·</span>
          <span>{bill.orderCount} طلب</span>
        </div>

        {/* The number first: «كم الإجمالي» is the question that opened this sheet. */}
        <div className="rounded-[var(--radius-md)] bg-[var(--color-primary-tint)] px-4 py-3">
          <p className="text-caption font-semibold text-[var(--color-text-secondary)]">الإجمالي</p>
          <p className="mt-0.5 text-h2 font-bold tabular-nums text-[var(--color-text)]" dir="ltr">
            {formatMoney(bill.total, currency)}
          </p>
          {bill.unpaid > 0 && bill.unpaid !== bill.total ? (
            <p className="mt-1 text-caption text-[var(--color-text-secondary)]">
              المتبقي عليك <span dir="ltr">{formatMoney(bill.unpaid, currency)}</span>
            </p>
          ) : null}
        </div>

        {items.length === 0 ? (
          <p className="py-6 text-center text-small text-[var(--color-text-secondary)]">
            ما فيه أصناف على هذي الطاولة
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
            {items.map((line) => (
              <li
                key={`${line.name}-${line.unitPrice}`}
                className="flex items-start justify-between gap-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-small font-semibold text-[var(--color-text)]">{line.name}</p>
                  <p className="text-caption text-[var(--color-text-secondary)]">
                    <span dir="ltr">{line.quantity}</span> ×{' '}
                    <span dir="ltr">{formatMoney(line.unitPrice, currency)}</span>
                  </p>
                </div>
                <p
                  className="shrink-0 text-small font-bold tabular-nums text-[var(--color-text)]"
                  dir="ltr"
                >
                  {formatMoney(line.total, currency)}
                </p>
              </li>
            ))}
          </ul>
        )}

        {/* Payment: transfer to the shop's account, or cash at the counter. */}
        {bill.iban ? (
          <section aria-label="الدفع بالتحويل" className="mt-4 space-y-2">
            <p className="flex items-center gap-1.5 text-label font-bold text-[var(--color-text)]">
              <Wallet className="h-4 w-4" aria-hidden="true" />
              التحويل على الآيبان
            </p>
            <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-border-strong)] px-3 py-2">
              <span
                dir="ltr"
                className="min-w-0 flex-1 select-all break-all text-small font-semibold tabular-nums text-[var(--color-text)]"
              >
                {formatIban(bill.iban)}
              </span>
              <button
                type="button"
                onClick={() => void copy(bill.iban ?? '', 'iban')}
                aria-label="نسخ الآيبان"
                className="inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--color-primary)] px-3 text-caption font-bold text-[var(--color-primary)]"
              >
                {copied === 'iban' ? (
                  <Check className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
                {copied === 'iban' ? 'تم النسخ' : 'نسخ'}
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] px-3 py-2">
              <span className="text-caption text-[var(--color-text-secondary)]">المبلغ</span>
              <div className="flex items-center gap-2">
                <span
                  className="text-small font-bold tabular-nums text-[var(--color-text)]"
                  dir="ltr"
                >
                  {formatMoney(payable, currency)}
                </span>
                <button
                  type="button"
                  onClick={() => void copy(payable.toFixed(3), 'amount')}
                  aria-label="نسخ المبلغ"
                  className="inline-flex min-h-12 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--color-border-strong)] px-3 text-caption font-semibold text-[var(--color-text)]"
                >
                  {copied === 'amount' ? (
                    <Check className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                  {copied === 'amount' ? 'تم' : 'نسخ'}
                </button>
              </div>
            </div>
            <p className="text-caption text-[var(--color-text-secondary)]">
              بعد التحويل، أرسل صورة التحويل للموظف — الموظف يقيّد المبلغ على طاولتك.
            </p>
            {claimState === 'done' ? (
              <p
                role="status"
                className="rounded-[var(--radius-md)] bg-[var(--color-success-tint)] px-3 py-2 text-caption font-semibold text-[var(--color-success)]"
              >
                وصلنا إشعارك — الموظف يتأكد من التحويل قبل ما يسكّر الحساب
              </p>
            ) : (
              <button
                type="button"
                disabled={claimState === 'busy' || !projectSlug || !tableSlug}
                onClick={() => void claimTransfer()}
                className="btn btn-primary min-h-[48px] w-full disabled:opacity-45"
              >
                {claimState === 'busy' ? 'جاري الإرسال…' : 'أرسلت التحويل'}
              </button>
            )}
            {claimError ? (
              <p role="alert" className="text-caption text-[var(--color-danger)]">
                {claimError}
              </p>
            ) : null}
          </section>
        ) : (
          <p className="mt-4 rounded-[var(--radius-md)] bg-[var(--color-primary-tint)] px-3 py-2.5 text-caption font-semibold text-[var(--color-text)]">
            الموظف مقبل عليك بالفاتورة — الدفع نقدًا عند الكاشير.
          </p>
        )}

        <button type="button" onClick={onClose} className="btn btn-secondary mt-3 w-full">
          إغلاق
        </button>
      </div>
    </Sheet>
  );
}
