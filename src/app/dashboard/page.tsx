// D1: Dashboard orchestrator — data fetching + wiring only.
// UI sections live in src/components/dashboard/* (extracted from the old
// ~590-line god component).
//
// Audit 2026-10-07: this page used to make 13 queries across FOUR sequential
// barriers (buildChecklist → KPI block → week scan) plus the auth and project
// lookups. Measured against production, EVERY query costs ~150 ms regardless of
// shape — a primary-key `select id` is as slow as the 7-day scan — so the cost
// is the number of sequential barriers, not the queries. The figures below are
// now derived in memory from three parallel datasets (see lib/dashboard-rollup).
import { getCurrentProject } from '@/lib/project';
import { recordOnboardingProgress } from '@/lib/onboarding-funnel';
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import type { ChecklistItem } from '@/lib/types';
import {
  buildDashboardRollup,
  checklistFromRollup,
  currentInstant,
  type OrderRow,
  type OpenOrder,
  type RecentOrder,
} from '@/lib/dashboard-rollup';
import { KpiCards } from '@/components/dashboard/kpi-cards';
import { NowStrip } from '@/components/dashboard/now-strip';
import { ChecklistSection } from '@/components/dashboard/checklist';
import { HourlySalesChart } from '@/components/dashboard/hourly-sales-chart';
import { RecentOrdersTable } from '@/components/dashboard/recent-orders-table';
import { LiveRefresh } from '@/components/dashboard/live-refresh';
import { WeeklySalesChart } from '@/components/dashboard/weekly-sales-chart';
import { TopProducts } from '@/components/dashboard/top-products';
import { NotificationsBanner } from '@/components/dashboard/notifications-banner';
import { AutoClosedUnpaidNotice } from '@/components/dashboard/auto-closed-unpaid-notice';

export default async function DashboardPage() {
  const ctx = await getCurrentProject();
  if (!ctx) redirect('/onboarding');

  const supabase = await createClient();

  // "Today" = Bahrain midnight (UTC+3). The server clock is UTC, so naive
  // setHours(0,0,0,0) would drop orders between 00:00-03:00 Bahrain time.
  const TZ = 'Asia/Bahrain';
  const dayFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const today = new Date(Date.parse(`${dayFmt.format(new Date())}T00:00:00+03:00`));
  const weekAgo = new Date(today.getTime() - 6 * 86_400_000);
  // `now` is the real current instant, NOT Bahrain midnight. The hourly chart
  // shows the last 7 hours ending NOW (the old `buildHourBuckets` used
  // `new Date()`); passing midnight here silently re-rendered the chart as
  // 12 ص–6 م every time the dashboard was opened in the evening.
  const now = currentInstant();

  // ONE parallel block replaces four sequential barriers (audit 2026-10-07,
  // measured: every query costs ~150ms regardless of shape, so what costs is
  // the NUMBER of sequential round-trips, not the queries themselves):
  //
  //   before: auth -> project -> checklist(4) -> KPIs(8) -> week7 scan   ~855ms
  //   after:  auth -> project -> this block                                ~300ms
  //
  //  1. windowOrders   — the 7-day window, with order_items. Feeds every
  //     money/quantity figure AND the recent-orders table (it is fetched
  //     newest-first, so its head IS the latest five).
  //  2. openOrders     — pending/preparing/ready, ANY date. Live KPIs must not
  //     be windowed: a ticket stuck in `preparing` for ten days is still
  //     blocking a table and must stay visible.
  //  3. activeTables   — the live table list (add/disable a table here).
  //  4. counts (3)     — head counts for the onboarding checklist, including
  //     the TOTAL order count (not the 7-day one).
  const [
    { data: windowOrders },
    { data: openOrders },
    { data: activeTables },
    { count: productCount },
    { count: tableCount },
    { count: totalOrderCount },
    { count: telegramLinkCount },
    { count: pushDeviceCount },
    { count: unpaidOrderCount },
    { data: autoClosedRows },
  ] = await Promise.all([
    supabase
      .from('orders')
      .select(
        'id, status, total_amount, type, order_number, created_at, table_id, tables(number), order_items(product_name, quantity, unit_price)'
      )
      .eq('project_id', ctx.project.id)
      .is('service_type', null)
      .gte('created_at', weekAgo.toISOString())
      .order('created_at', { ascending: false }),
    supabase
      .from('orders')
      .select('id, status, table_id, total_amount')
      .eq('project_id', ctx.project.id)
      .is('service_type', null)
      .in('status', ['pending', 'preparing', 'ready']),
    supabase
      .from('tables')
      .select('id')
      .eq('project_id', ctx.project.id)
      .eq('is_active', true),
    supabase
      .from('products')
      .select('*', { count: 'exact', head: true })
      .eq('project_id', ctx.project.id),
    supabase
      .from('tables')
      .select('*', { count: 'exact', head: true })
      .eq('project_id', ctx.project.id),
    supabase
      .from('orders')
      .select('*', { count: 'exact', head: true })
      .eq('project_id', ctx.project.id),
    // Alert wiring, so a merchant who never opens the kitchen screen still
    // learns that no channel will reach them (the same two counts the kitchen
    // page passes, and both are head-only — no rows cross the wire):
    //   • telegram_links — project-wide, members may read it;
    //   • push_subscriptions — RLS is per-user, so this is THEIR devices; the eq()
    //     is still required: RLS does not imply the project (2026-12-14 review).
    supabase
      .from('telegram_links')
      .select('*', { count: 'exact', head: true })
      .eq('project_id', ctx.project.id),
    supabase
      .from('push_subscriptions')
      .select('*', { count: 'exact', head: true })
      .eq('project_id', ctx.project.id),
    // Money still owed — the exact rule /dashboard/unpaid reads: unpaid,
    // not cancelled, a real consumption order, non-zero. Head-only count in the
    // same barrier (no extra round-trip).
    supabase
      .from('orders')
      .select('*', { count: 'exact', head: true })
      .eq('project_id', ctx.project.id)
      .is('paid_at', null)
      .neq('status', 'cancelled')
      .is('service_type', null)
      .gt('total_amount', 0),
    // Tables the 8-hour sweep released with money still on them. The sweep is
    // silent by design (see auto-closed-unpaid-notice), so the overview has to
    // say it out loud. Embedded filter = the same rule /dashboard/unpaid reads.
    supabase
      .from('table_sessions')
      .select('id, orders!inner(total_amount, status, paid_at, service_type)')
      .eq('project_id', ctx.project.id)
      .eq('closed_automatically', true)
      .gte('closed_at', new Date(now - 86_400_000).toISOString())
      .is('orders.paid_at', null)
      .is('orders.service_type', null)
      .neq('orders.status', 'cancelled')
      .limit(200),
  ]);

  // Sessions the 8-hour sweep released with money still unpaid. A table that is
  // gone from the board but still owes money is invisible without this.
  const autoClosedSessions = (autoClosedRows ?? []).length;
  const autoClosedAmount = (autoClosedRows ?? []).reduce(
    (sum, row) =>
      sum +
      ((row as unknown as { orders?: { total_amount?: number | string }[] }).orders ?? []).reduce(
        (inner, order) => inner + Number(order.total_amount ?? 0),
        0
      ),
    0
  );

  // Chart labels are locale work (Intl), aggregation is not — build the label
  // maps once here and hand them to the pure rollup.
  const hourFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23',
  });
  const hourLabelFmt = new Intl.DateTimeFormat('ar-BH', {
    numberingSystem: 'latn', hour: 'numeric', timeZone: TZ,
  });
  const hourLabels = new Map<string, string>();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now - i * 3_600_000);
    const parts = hourFmt.formatToParts(d);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    hourLabels.set(
      `${get('year')}-${get('month')}-${get('day')}T${get('hour').padStart(2, '0')}`,
      hourLabelFmt.format(d)
    );
  }
  const weekdayFmt = new Intl.DateTimeFormat('ar-BH', {
    numberingSystem: 'latn', weekday: 'short', timeZone: TZ,
  });
  const dayLabels = new Map<string, string>();
  for (let i = 6; i >= 0; i--) {
    const key = dayFmt.format(new Date(weekAgo.getTime() + i * 86_400_000));
    dayLabels.set(key, weekdayFmt.format(new Date(`${key}T00:00:00+03:00`)));
  }

  const rollup = buildDashboardRollup({
    windowOrders: (windowOrders ?? []) as OrderRow[],
    openOrders: (openOrders ?? []) as OpenOrder[],
    recentOrders: (windowOrders ?? []).slice(0, 5) as RecentOrder[],
    now,
    hourLabels,
    dayLabels,
  });

  const {
    todayOrders, yesterdayOrders, todaySales, yesterdaySales,
    pendingCount, pendingValue, occupiedTableIds, byDay7, hourBuckets, peakHour, topProducts,
  } = rollup;

  const checklist = checklistFromRollup(
    {
      products: productCount ?? 0,
      tables: tableCount ?? 0,
      orders: totalOrderCount ?? 0,
    },
    ctx.project
  ) as ChecklistItem[];
  const doneCount = checklist.filter((c) => c.done).length;
  const allDone = doneCount === checklist.length;

  // T13 funnel: record which onboarding steps this project has reached, once each.
  // The write is scheduled with after() inside the helper, so it lands after the
  // response and never adds to this page's latency. Best-effort — it cannot throw.
  recordOnboardingProgress(ctx.project.id, checklist);

  const salesDelta =
    yesterdaySales > 0
      ? Math.round(((todaySales - yesterdaySales) / yesterdaySales) * 100)
      : null;
  const ordersDelta = todayOrders - yesterdayOrders;

  const totalActiveTables = (activeTables ?? []).length;
  const occupiedCount = occupiedTableIds.size;

  // Live tickets split by what the merchant can DO about them. No extra query:
  // `openOrders` is already in hand and deliberately NOT windowed, so a ticket
  // stuck for ten days still shows up.
  const openByStatus = (openOrders ?? []).reduce(
    (acc: { pending: number; preparing: number; ready: number }, order) => {
      if (order.status === 'pending') acc.pending += 1;
      else if (order.status === 'preparing') acc.preparing += 1;
      else if (order.status === 'ready') acc.ready += 1;
      return acc;
    },
    { pending: 0, preparing: 0, ready: 0 }
  );

  const top3 = [...topProducts.entries()]
    .sort((a, b) => b[1].revenue - a[1].revenue)
    .slice(0, 3);


  // Vercel runs UTC — without an explicit timeZone the TODAY chip would show
  // UTC and the date would flip a day between 00:00–03:00 Bahrain time.
  const nowTime = new Date().toLocaleTimeString('ar-BH-u-nu-latn', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Bahrain',
  });
  const todayLabel = new Date().toLocaleDateString('ar-BH-u-nu-latn', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Bahrain',
  });

  return (
    <div className="page">
      {/* Live-update safety net: realtime on orders + a 60s heartbeat. Without
          this the home screen froze at page-load data and the merchant had to
          hit refresh to see new orders. Renders nothing. */}
      <LiveRefresh projectId={ctx.project.id} />
      {/* Topbar — greeting + today chip */}
      <div className="mb-7">
        <h1 className="font-display text-h1 font-bold">
          مرحبًا، {ctx.userName ?? ctx.project.name}
        </h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-caption text-[var(--color-text-secondary)]">
            {ctx.userName ? `${ctx.project.name} · ` : null}
            {todayLabel}
          </p>
          <div
            className="shrink-0 whitespace-nowrap rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1 font-mono text-caption tabular-nums text-[var(--color-text)]"
          >
            اليوم · {nowTime}
          </div>
        </div>
      </div>

      {/* Alert wiring: the kitchen screen is not the only place a missed order
          hurts — a merchant who works from the overview never saw this. */}
      <NotificationsBanner
        telegramLinked={(telegramLinkCount ?? 0) > 0}
        pushDevices={pushDeviceCount ?? 0}
      />

      <AutoClosedUnpaidNotice
        sessions={autoClosedSessions}
        amount={autoClosedAmount}
        currency={ctx.project.currency}
      />

      {/* FIRST question first: what is waiting for the merchant right now, with
          the verb to act on it. The KPI cards below are history; this is the shift. */}
      <NowStrip
        pending={openByStatus.pending}
        preparing={openByStatus.preparing}
        ready={openByStatus.ready}
        unpaid={unpaidOrderCount ?? 0}
      />

      <KpiCards
        todaySales={todaySales}
        currency={ctx.project.currency}
        salesDelta={salesDelta}
        peakHour={peakHour}
        todayOrders={todayOrders}
        ordersDelta={ordersDelta}
        pendingCount={pendingCount}
        pendingValue={pendingValue}
        occupiedCount={occupiedCount}
        totalActiveTables={totalActiveTables}
      />

      <ChecklistSection checklist={checklist} doneCount={doneCount} allDone={allDone} />

      {/* A store with zero orders used to render four empty panels (hourly chart, latest
          orders, 7-day chart, top products) one under another — the same sentence four
          times, and nothing to do (docs/ux-audit.md §3.3). One actionable block instead. */}
      {totalOrderCount === 0 ? (
        <section className="dashboard-card card mb-8 p-6 text-center">
          <p className="section-title">أول طلب</p>
          <h2 className="mt-1 text-lg font-bold">ما فيه طلبات بعد — جرّب الدورة كاملة</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[var(--color-text-secondary)]">
            افتح نقطة البيع وسجّل طلباً، أو افتح قائمة الطاولة من جوالك مثل ما يسوي الزبون.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link href="/dashboard/pos" className="btn btn-primary">
              افتح نقطة البيع
            </Link>
            {/* The storefront root, not /menu/table-1: the old link hardcoded table-1's slug
                (404 once a merchant renames it) and carried no signed token, so its cart
                refused to send (critique 2027-01-02, F6/F7). */}
            <Link href={`/${ctx.project.slug}`} className="btn btn-secondary">
              قائمة المتجر (كعميل)
            </Link>
          </div>
        </section>
      ) : (
        <>
          {/* Grid 2 — hourly sales + latest orders table */}
          <section className="mb-8 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <HourlySalesChart hourBuckets={hourBuckets} currency={ctx.project.currency} />
            <RecentOrdersTable
              recentOrders={rollup.recentOrders}
              currency={ctx.project.currency}
            />
          </section>

          {/* Last 7 days + top 3 */}
          <section className="mb-8 grid gap-6 lg:grid-cols-2">
            <WeeklySalesChart byDay7={byDay7} currency={ctx.project.currency} />
            <TopProducts top3={top3} currency={ctx.project.currency} />
          </section>
        </>
      )}
    </div>
  );
}
