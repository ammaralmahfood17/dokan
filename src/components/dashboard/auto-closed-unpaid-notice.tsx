import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { formatMoney } from '@/lib/utils';

/**
 * «طاولات أُغلقت آليًا وفيها مبلغ غير محصّل».
 *
 * The 8-hour sweep in `auto_close_table_sessions` closes quiet tables whether or
 * not the money was collected — that is the right behaviour (an abandoned table
 * must not block the floor), but it is SILENT: the session leaves the board with
 * the amount still owed, and nobody is told. Measured before adding this: 255
 * sessions and ~484 BHD since November.
 *
 * So the sweep keeps working and the merchant gets told exactly where to look.
 * It reads the same rule /dashboard/unpaid does, so the two can never disagree.
 */
export function AutoClosedUnpaidNotice({
  sessions,
  amount,
  currency,
}: {
  sessions: number;
  amount: number;
  currency: string;
}) {
  if (sessions <= 0 || amount <= 0) return null;

  return (
    <Link
      href="/dashboard/unpaid"
      className="mb-3 flex min-h-12 items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-warn)] bg-[var(--color-warn-tint)] px-3 py-2 text-small font-semibold text-[var(--color-warn)]"
    >
      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span dir="ltr">{sessions}</span> طاولة أُغلقت آليًا وفيها{' '}
        <span dir="ltr">{formatMoney(amount, currency)}</span> غير محصّلة (آخر 24 ساعة) — راجع
        المستحقات
      </span>
    </Link>
  );
}
