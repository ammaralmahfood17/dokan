// D1: Recent orders list — extracted from dashboard/page.tsx.
// v2.0: list rows instead of a 4-column table (the table clipped its amount and
// status columns below 420px), StatusBadge = colour + word, Money once.
import Link from 'next/link';
import { Money, Num } from '@/components/ui/money';
import { StatusBadge } from '@/components/ui/badge';
import { tableLabel, type RecentOrder } from '@/lib/dashboard-data';

export function RecentOrdersTable({
  recentOrders,
  currency,
}: {
  recentOrders: RecentOrder[];
  currency: string;
}) {
  return (
    <section className="chart-container rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] px-5 py-4">
        <h2 className="text-h3 font-semibold text-[var(--color-text)]">آخر الطلبات</h2>
        <Link
          href="/dashboard/orders"
          className="inline-flex min-h-12 items-center text-caption font-semibold text-[var(--color-accent)]"
        >
          عرض الكل
        </Link>
      </div>

      {!recentOrders?.length ? (
        <div className="px-5 py-6">
          <p className="text-small text-[var(--color-text-secondary)]">
            ما فيه طلبات حاليًا — أول طلب يظهر هنا مباشرة.
          </p>
          <Link
            href="/dashboard/pos"
            className="mt-2 inline-flex min-h-12 items-center text-label font-semibold text-[var(--color-accent)]"
          >
            افتح نقطة البيع
          </Link>
        </div>
      ) : (
        <ul>
          {recentOrders.map((o) => (
            <li
              key={o.id}
              className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] px-5 py-3 last:border-b-0"
            >
              <div className="min-w-0">
                <p className="truncate text-label font-semibold text-[var(--color-text)]">
                  <Num>#{String(o.order_number).padStart(3, '0')}</Num>
                  <span className="text-[var(--color-text-secondary)]"> · </span>
                  {tableLabel(o)}
                </p>
                <StatusBadge status={o.status} className="mt-1" />
              </div>
              <Money
                amount={Number(o.total_amount)}
                currency={currency}
                className="shrink-0 text-label font-bold text-[var(--color-text)]"
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
