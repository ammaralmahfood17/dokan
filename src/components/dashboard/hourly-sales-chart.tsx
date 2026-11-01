// D1: Hourly sales bar chart — extracted from dashboard/page.tsx.
// Pure CSS bars (no chart library — Karpathy: don't add a dependency the
// current charts don't need). aria-label carries the full data for SRs.
// v2.0: neutral ink bars (the old linear-gradient left with the palette) and
// labels in the flow instead of an absolute overflow row.
import { formatMoney } from '@/lib/utils';
import { Num } from '@/components/ui/money';
import type { HourBucket } from '@/lib/dashboard-data';

export function HourlySalesChart({
  hourBuckets,
  currency,
}: {
  hourBuckets: HourBucket[];
  currency: string;
}) {
  const maxHourRevenue = Math.max(...hourBuckets.map((b) => b.revenue), 0.001);

  return (
    <section className="chart-container rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] px-5 py-4">
        <h2 className="text-h3 font-semibold text-[var(--color-text)]">المبيعات بالساعة</h2>
        <span className="text-caption text-[var(--color-text-secondary)]">آخر 7 ساعات</span>
      </div>
      <div className="px-5 py-5">
        {hourBuckets.every((b) => b.revenue === 0) ? (
          <p className="text-small text-[var(--color-text-secondary)]">
            ما فيه مبيعات اليوم — أول طلب يظهر هنا.
          </p>
        ) : (
          <div
            className="flex h-40 items-end gap-2"
            role="img"
            aria-label={`المبيعات بالساعة — ${hourBuckets.map((b) => `${b.label} ${formatMoney(b.revenue, currency)}`).join('، ')}`}
          >
            {hourBuckets.map((b) => (
              <div
                key={b.key}
                className="flex h-full flex-1 flex-col items-center gap-1.5"
                title={`${b.label} — ${formatMoney(b.revenue, currency)}`}
              >
                <div className="flex w-full flex-1 items-end">
                  <div
                    className="w-full rounded-t-[4px] bg-[var(--color-ink)] transition-opacity duration-[var(--motion-fast)] hover:opacity-80"
                    style={{
                      height: `${Math.max((b.revenue / maxHourRevenue) * 100, b.revenue > 0 ? 8 : 2)}%`,
                    }}
                  />
                </div>
                <Num className="text-caption text-[var(--color-text-secondary)]">{b.label}</Num>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
