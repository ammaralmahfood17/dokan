// D1: Top products (by revenue) — extracted from dashboard/page.tsx.
// v2.0: neutral rank pill, quantities in <Num>, revenue through <Money>.
import Link from 'next/link';
import { Money, Num } from '@/components/ui/money';
import type { WeekTopStat } from '@/lib/dashboard-data';

export function TopProducts({
  top3,
  currency,
}: {
  top3: [string, WeekTopStat][];
  currency: string;
}) {
  return (
    <section className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] px-5 py-4">
        <h2 className="text-h3 font-semibold text-[var(--color-text)]">
          الأكثر مبيعًا هذا الأسبوع
        </h2>
        <Link
          href="/dashboard/analytics"
          className="inline-flex min-h-12 items-center text-caption font-semibold text-[var(--color-accent)]"
        >
          التفاصيل
        </Link>
      </div>
      <div className="px-5 py-4">
        {top3.length === 0 ? (
          <p className="text-small text-[var(--color-text-secondary)]">
            ما فيه منتجات مباعة هذا الأسبوع.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--color-border)]">
            {top3.map(([name, stat], idx) => (
              <li key={name} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <span
                  aria-hidden="true"
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary-tint)] text-caption font-bold text-[var(--color-text)]"
                >
                  <Num>{idx + 1}</Num>
                </span>
                <span className="min-w-0 flex-1 truncate text-label font-semibold text-[var(--color-text)]">
                  {name}
                </span>
                <span className="shrink-0 text-caption text-[var(--color-text-secondary)]">
                  <Num>{stat.qty}</Num> قطعة
                </span>
                <Money
                  amount={stat.revenue}
                  currency={currency}
                  className="w-20 shrink-0 text-end text-label font-bold text-[var(--color-text)]"
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
