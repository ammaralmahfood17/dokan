'use client';

import { useRouter } from 'next/navigation';
import { TrendingUp, ShoppingBag, Banknote, ReceiptText, XCircle, Printer, RefreshCcw } from 'lucide-react';
import { formatBahrainDate, formatMoney } from '@/lib/utils';
import { Num } from '@/components/ui/money';
import type { AnalyticsData, Range } from './page';

const RANGES: { value: Range; label: string }[] = [
  { value: 'today', label: 'اليوم' },
  { value: '7d', label: '7 أيام' },
  { value: '30d', label: '30 يوم' },
];

/** Percent change vs previous period; null when there's no baseline */
function pctChange(curr: number, prev: number): number | null {
  if (prev === 0 && curr === 0) return null;
  if (prev === 0) return 100;
  return Math.round(((curr - prev) / prev) * 100);
}

/** Comparison badge: green up / red down (inverted for cancelled) */
function DeltaBadge({ curr, prev, invert = false }: { curr: number; prev: number; invert?: boolean }) {
  const pct = pctChange(curr, prev);
  if (pct === null) return null;
  const up = pct >= 0;
  const good = invert ? !up : up;
  const cls = good
    ? 'bg-[var(--color-success-tint)] text-[var(--color-success)]'
    : 'bg-[var(--color-danger-tint)] text-[var(--color-danger)]';
  const arrow = up ? '▲' : '▼';
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-caption font-bold ${cls}`}>
      {arrow} {Math.abs(pct)}%
    </span>
  );
}

function KpiCard({
  icon,
  iconCls,
  label,
  value,
  delta,
}: {
  icon: React.ReactNode;
  iconCls: string;
  label: string;
  value: string;
  delta: React.ReactNode;
}) {
  return (
    <div className="dashboard-stat card card-body">
      <div className={`mb-2 flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] ${iconCls}`}>
        {icon}
      </div>
      <p className="text-lg font-bold leading-tight tabular-nums [overflow-wrap:anywhere] sm:text-2xl" dir="ltr">{value}</p>
      <div className="flex items-center gap-1.5">
        <p className="section-title mb-0">{label}</p>
        {delta}
      </div>
    </div>
  );
}

export function AnalyticsClient({
  range,
  currency,
  data,
  projectName,
  fetchError,
}: {
  range: Range;
  currency: string;
  data: AnalyticsData;
  projectName: string;
  fetchError: string | null;
}) {
  const router = useRouter();
  const { kpi, prevKpi, byDay, byHour, topProducts, byType } = data;

  const maxDayRevenue = Math.max(...byDay.map((d) => d.revenue), 1);
  const maxHourCount = Math.max(...byHour.map((h) => h.count), 1);
  const maxProductQty = Math.max(...topProducts.map((p) => p.quantity), 1);
  const totalByType = byType.reduce((s, t) => s + t.count, 0) || 1;

  function setRange(r: Range) {
    // A range toggle is not a new place: replace keeps repeated taps from
    // stacking a history entry per chip (the hesitation rule).
    router.replace(r === '7d' ? '/dashboard/analytics' : `/dashboard/analytics?range=${r}`);
  }

  return (
    <div className="page">
      <div className="page-header print-hidden">
        <div>
          <h1>الإحصائيات</h1>
          <p>أداء {projectName} — {RANGES.find((r) => r.value === range)?.label}</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="btn btn-secondary btn-sm print-hidden min-h-12"
          >
            <Printer className="h-4 w-4" />
            طباعة
          </button>
        </div>
      </div>

      {/* Print-only header — FIX-A-008: h2 بدل h1 (هرمية عنوان واحدة لكل صفحة) */}
      <div className="hidden print:block mb-4">
        <h2 className="text-lg font-bold">تقرير الإحصائيات — {projectName}</h2>
        <p className="text-caption text-[var(--color-text-secondary)]">
          {RANGES.find((r) => r.value === range)?.label} · {formatBahrainDate(new Date())}
        </p>
      </div>

      {/* Range tabs */}
      <div className="mb-5 flex gap-1.5 print-hidden">
        {RANGES.map((r) => (
          <button
            key={r.value}
            type="button"
            onClick={() => setRange(r.value)}
            aria-pressed={range === r.value}
            className={`min-h-12 rounded-full px-4 py-1.5 text-caption font-bold transition-colors ${
              range === r.value
                ? 'bg-[var(--color-primary)] text-white'
                : 'border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)]'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* KPI cards */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard
          icon={<ShoppingBag className="h-4 w-4" />}
          iconCls="bg-[var(--color-primary-tint)] text-[var(--color-primary)]"
          label="الطلبات"
          value={String(kpi.orders)}
          delta={<DeltaBadge curr={kpi.orders} prev={prevKpi.orders} />}
        />
        <KpiCard
          icon={<Banknote className="h-4 w-4" />}
          iconCls="bg-[var(--color-success-tint)] text-[var(--color-success)]"
          label="الإيراد"
          value={formatMoney(kpi.revenue, currency)}
          delta={<DeltaBadge curr={kpi.revenue} prev={prevKpi.revenue} />}
        />
        <KpiCard
          icon={<ReceiptText className="h-4 w-4" />}
          iconCls="bg-[var(--color-warn-tint)] text-[var(--color-warn)]"
          label="متوسط الطلب"
          value={formatMoney(kpi.avgOrder, currency)}
          delta={<DeltaBadge curr={kpi.avgOrder} prev={prevKpi.avgOrder} />}
        />
        <KpiCard
          icon={<XCircle className="h-4 w-4" />}
          iconCls="bg-[var(--color-danger-tint)] text-[var(--color-danger)]"
          label="ملغى"
          value={String(kpi.cancelled)}
          delta={<DeltaBadge curr={kpi.cancelled} prev={prevKpi.cancelled} invert />}
        />
      </div>

      {fetchError ? (
        <div className="card card-body py-10 text-center">
          <RefreshCcw className="mx-auto mb-3 h-8 w-8 text-[var(--color-danger)]" />
          <h3 className="text-sm font-bold text-[var(--color-danger)]">{fetchError}</h3>
          <p className="mt-1 text-caption text-[var(--color-text-secondary)]">
            تحقق من اتصالك ثم أعد المحاولة.
          </p>
          <button
            type="button"
            onClick={() => router.refresh()}
            className="btn btn-secondary btn-sm mt-4"
          >
            إعادة المحاولة
          </button>
        </div>
      ) : kpi.orders === 0 ? (
        <div className="card card-body py-10 text-center">
          <TrendingUp className="mx-auto mb-3 h-8 w-8 text-[var(--color-text-muted)]" />
          <h2 className="text-sm font-bold">ما فيه بيانات في هذه الفترة</h2>
          <p className="mt-1 text-caption text-[var(--color-text-secondary)]">
            أول طلب سيظهر هنا — جرّب فترات أطول أو افتح POS.
          </p>
        </div>
      ) : (
        <>
          {/* Revenue by day */}
          <section className="mb-6 card card-body">
            <h2 className="mb-4 text-sm font-bold">الإيراد اليومي</h2>
            <div
              className="flex h-36 items-end gap-1.5"
              dir="ltr"
              role="img"
              aria-label={`الإيراد اليومي — ${byDay.map((d) => `${d.label} ${formatMoney(d.revenue, currency)}`).join('، ')}`}
            >
              {byDay.map((d, idx) => (
                <div key={d.key} className="group relative flex h-full min-w-0 flex-1 flex-col items-center gap-1" title={`${d.label} — ${formatMoney(d.revenue, currency)}`}>
                  {/* Value: only on the top bar (always) or on hover (desktop) */}
                  <span
                    className={`hidden whitespace-nowrap sm:inline text-caption font-semibold text-[var(--color-text-muted)] ${
                      d.revenue === maxDayRevenue
                        ? 'opacity-100'
                        : 'opacity-0 transition-opacity group-hover:opacity-100'
                    }`}
                  >
                    {d.revenue > 0 ? formatMoney(d.revenue, currency).split(' ')[0] : ''}
                  </span>
                  {/* The PLOT area is the only box with a definite height, so the
                      bar's percentage resolves against it. Without this wrapper the
                      column was auto-height and every bar computed to 0px — the
                      chart rendered empty for every merchant (audit 2026-10-22). */}
                  <div className="flex w-full flex-1 items-end">
                    <div
                      className="w-full rounded-t-[4px] bg-[var(--color-primary)] transition-opacity group-hover:opacity-80"
                      style={{ height: `${Math.max((d.revenue / maxDayRevenue) * 100, d.revenue > 0 ? 4 : 2)}%` }}
                    />
                  </div>
                  {/* Weekday labels: 30d shows every 5th; a week shows all of them from `sm`
                      up and every other one on a phone — seven full Arabic weekday names do not
                      fit in 320px, and truncating them ("الأربع…") is worse than spacing them out. */}
                  <span
                    className={`w-full whitespace-nowrap text-center text-caption text-[var(--color-text-secondary)] ${
                      byDay.length > 7
                        ? idx % 5 !== 0 && idx !== byDay.length - 1
                          ? 'invisible'
                          : ''
                        : idx % 2 === 1 && idx !== byDay.length - 1
                          ? 'max-sm:hidden'
                          : ''
                    }`}
                  >
                    {d.label}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <div className="mb-6 grid gap-6 lg:grid-cols-2">
            {/* Peak hours */}
            <section className="card card-body">
              <h2 className="mb-4 text-sm font-bold">ذروة الساعات</h2>
              <div
                className="flex h-28 items-end gap-1"
                dir="ltr"
                role="img"
                aria-label={`ذروة الساعات — ${byHour.map((h, i) => (h.count > 0 ? `ساعة ${i} عدد ${h.count}` : '')).filter(Boolean).join('، ') || 'لا توجد طلبات'}`}
              >
                {byHour.map((h) => (
                  <div key={h.label} className="group relative flex h-full flex-1 flex-col justify-end">
                    <div
                      className={`w-full rounded-t-[4px] transition-colors ${
                        h.count === maxHourCount
                          ? 'bg-[var(--color-primary)]'
                          : 'bg-[var(--color-primary-tint)] group-hover:bg-[var(--color-primary)]'
                      }`}
                      style={{ height: `${Math.max((h.count / maxHourCount) * 100, h.count > 0 ? 3 : 1.5)}%` }}
                    />
                  </div>
                ))}
              </div>
              <div className="mt-1.5 flex justify-between text-caption text-[var(--color-text-muted)]" dir="ltr">
                <span>12ص</span>
                <span>6ص</span>
                <span>12م</span>
                <span>6م</span>
                <span>11م</span>
              </div>
            </section>

            {/* Top products */}
            <section className="card card-body">
              <h2 className="mb-0.5 text-sm font-bold">الأكثر مبيعًا</h2>
              <p className="mb-4 text-caption text-[var(--color-text-muted)]">
                مرتّب بعدد الوحدات المباعة — الرقم الأول وحدات، ثم الإيراد
              </p>
              {topProducts.length === 0 ? (
                <p className="text-caption text-[var(--color-text-muted)]">ما فيه منتجات مباعة في هذه الفترة</p>
              ) : (
                <ul className="space-y-2.5">
                  {topProducts.map((p) => (
                    <li key={p.name}>
                      <div className="mb-1 flex items-center justify-between gap-2 text-caption">
                        <span className="truncate font-semibold">{p.name}</span>
                        <span className="shrink-0 font-bold text-[var(--color-text-secondary)]">
                          <Num>{p.quantity}</Num> وحدة · <span dir="ltr">{formatMoney(p.revenue, currency)}</span>
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-[var(--color-border)]">
                        <div
                          className="h-full rounded-full bg-[var(--color-primary)]"
                          style={{ width: `${(p.quantity / maxProductQty) * 100}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* By type */}
            <section className="card card-body">
              <h2 className="mb-4 text-sm font-bold">حسب نوع الطلب</h2>
              <ul className="space-y-2.5">
                {byType.map((t) => (
                  <li key={t.type}>
                    <div className="mb-1 flex items-center justify-between text-caption">
                      <span className="font-semibold">{t.type}</span>
                      <span className="text-[var(--color-text-secondary)]">{t.count}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--color-border)]">
                      <div
                        className="h-full rounded-full bg-[var(--color-primary)]"
                        style={{ width: `${(t.count / totalByType) * 100}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}
    </div>
  );
}