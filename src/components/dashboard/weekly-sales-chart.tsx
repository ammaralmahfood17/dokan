// D1: Weekly (7-day) sales bar chart — extracted from dashboard/page.tsx.
// v2.0: ink bars, labels in the flow, numbers isolated with <Num>.
import { formatMoney } from '@/lib/utils';
import { Num } from '@/components/ui/money';
import type { DayBucket } from '@/lib/dashboard-data';

export function WeeklySalesChart({
  byDay7,
  currency,
}: {
  byDay7: DayBucket[];
  currency: string;
}) {
  const maxDayRevenue = Math.max(...byDay7.map((d) => d.revenue), 0.001);

  return (
    <section className="chart-container rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="border-b border-[var(--color-border)] px-5 py-4">
        <h2 className="text-h3 font-semibold text-[var(--color-text)]">مبيعات آخر 7 أيام</h2>
      </div>
      <div className="px-5 py-5">
        {byDay7.every((d) => d.revenue === 0) ? (
          <p className="text-small text-[var(--color-text-secondary)]">
            ما فيه مبيعات هذا الأسبوع — أول طلب يظهر هنا.
          </p>
        ) : (
          <div
            className="flex h-36 items-end gap-2"
            dir="ltr"
            role="img"
            aria-label={`مبيعات آخر 7 أيام — ${byDay7.map((d) => `${d.label} ${formatMoney(d.revenue, currency)}`).join('، ')}`}
          >
            {byDay7.map((d) => (
              <div
                key={d.key}
                className="flex h-full flex-1 flex-col items-center gap-1.5"
                title={`${d.label} — ${formatMoney(d.revenue, currency)}`}
              >
                <div className="flex w-full flex-1 items-end">
                  <div
                    className="w-full rounded-t-[4px] bg-[var(--color-ink)] transition-opacity duration-[var(--motion-fast)] hover:opacity-80"
                    style={{
                      height: `${Math.max((d.revenue / maxDayRevenue) * 100, d.revenue > 0 ? 4 : 2)}%`,
                    }}
                  />
                </div>
                <Num className="text-caption text-[var(--color-text-secondary)]">{d.label}</Num>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
