// D1: KPI stat cards — the dashboard's 2×2 mobile grid (4-up at ≥1024).
// v2.0: no emoji, no indigo, money through <Money>, counters through <Num>,
// tables read «0 من 0» or «أضف أول طاولة» instead of a bare «0/0».
import Link from 'next/link';
import { StatCard } from '@/components/ui/card';
import { Money, Num } from '@/components/ui/money';
import type { HourBucket } from '@/lib/dashboard-data';

const LINK_CLASS = 'block h-full rounded-[var(--radius-lg)]';

export function KpiCards({
  todaySales,
  currency,
  salesDelta,
  peakHour,
  todayOrders,
  ordersDelta,
  pendingCount,
  pendingValue,
  occupiedCount,
  totalActiveTables,
}: {
  todaySales: number;
  currency: string;
  salesDelta: number | null;
  peakHour: HourBucket | undefined;
  todayOrders: number | null;
  ordersDelta: number;
  pendingCount: number | null;
  /** Value of orders still in the kitchen — shown so «مبيعات اليوم» is not read as cash. */
  pendingValue: number;
  occupiedCount: number;
  totalActiveTables: number;
}) {
  const hasTables = totalActiveTables > 0;

  return (
    <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Link href="/dashboard/analytics" className={LINK_CLASS}>
        <StatCard
          className="h-full p-4 lg:p-6"
          label="مبيعات اليوم"
          value={
            <span className="font-display text-h3 lg:text-h2">
              <Money amount={todaySales} currency={currency} />
            </span>
          }
          hint={
            <>
              {salesDelta !== null ? (
                <span
                  className={`block font-semibold ${
                    salesDelta >= 0 ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'
                  }`}
                >
                  {salesDelta >= 0 ? '↑' : '↓'} <Num>{Math.abs(salesDelta)}</Num>٪ عن أمس
                </span>
              ) : (
                <span className="block">لا مبيعات أمس</span>
              )}
              {pendingValue > 0 && (
                <span className="mt-0.5 block">
                  منها <Money amount={pendingValue} currency={currency} /> قيد التحضير
                </span>
              )}
              {peakHour && peakHour.revenue > 0 && (
                <span className="mt-0.5 block">وقت الذروة <Num>{peakHour.label}</Num></span>
              )}
            </>
          }
        />
      </Link>

      <Link href="/dashboard/orders" className={LINK_CLASS}>
        <StatCard
          className="h-full p-4 lg:p-6"
          label="عدد الطلبات"
          value={<Num className="font-display text-h3 lg:text-h2">{todayOrders ?? 0}</Num>}
          hint={
            ordersDelta !== 0 ? (
              <span
                className={`block font-semibold ${
                  ordersDelta > 0 ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'
                }`}
              >
                {ordersDelta > 0 ? '↑' : '↓'} <Num>{Math.abs(ordersDelta)}</Num> عن أمس
              </span>
            ) : (
              <span className="block">مثل أمس</span>
            )
          }
        />
      </Link>

      <Link href="/dashboard/kitchen" className={LINK_CLASS}>
        <StatCard
          className="h-full p-4 lg:p-6"
          label="قيد التنفيذ"
          value={<Num className="font-display text-h3 lg:text-h2">{pendingCount ?? 0}</Num>}
          hint={(pendingCount ?? 0) > 0 ? 'شاشة المطبخ' : 'كل شيء جاهز'}
        />
      </Link>

      <Link href="/dashboard/tables" className={LINK_CLASS}>
        {hasTables ? (
          <StatCard
            className="h-full p-4 lg:p-6"
            label="الطاولات النشطة"
            value={
              <span className="font-display text-h3 lg:text-h2">
                <Num>{occupiedCount}</Num> من <Num>{totalActiveTables}</Num>
              </span>
            }
            hint={occupiedCount > 0 ? 'مشغولة الآن' : 'كلها متاحة'}
          />
        ) : (
          <StatCard
            className="h-full p-4 lg:p-6"
            label="الطاولات النشطة"
            value={<span className="text-h3">أضف أول طاولة</span>}
            hint="أنشئ طاولة ورمز QR ليطلب العملاء من الجوال"
          />
        )}
      </Link>
    </div>
  );
}
