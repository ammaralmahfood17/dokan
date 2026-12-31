'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildTicket,
  needsPaymentConfirm,
  STAGE_RANK,
  STAGE_TAB_LABELS,
  TAB_LABELS,
  type OrderRow,
} from '@/lib/kitchen-tickets';
import { toast } from 'sonner';
import {
  Bell,
  BellRing,
  Check,
  Eye,
  Inbox,
  Maximize2,
  Minimize2,
  Monitor,
  Radio,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import type { OrderStatus } from '@/lib/types';
import { belongsToStation, roundsForStation } from '@/lib/kitchen-stations';
import { serviceRequestAction } from '@/lib/service-request-action';
import { arabicNewOrders } from '@/lib/arabic';

/* ========== FIX-C-002: Audio System (extracted hook) ========== */
import { NotificationsBanner } from '@/components/dashboard/notifications-banner';
import { useKitchenAudio } from '@/components/dashboard/kitchen/use-kitchen-audio';
import { useOnline } from '@/components/ui/use-online';
// FIX-C-002: بطاقة الطلب مستخرجة
import { KitchenTicket } from '@/components/dashboard/kitchen/kitchen-ticket';
import { Modal } from '@/components/ui/modal';
import { useKitchenRounds, type TicketWithItems } from '@/components/dashboard/kitchen/use-kitchen-rounds';
import { KitchenTablesStrip } from '@/components/dashboard/kitchen/kitchen-tables-strip';
import { CancelOrderDialog } from '@/components/dashboard/orders/cancel-order-dialog';
// FIX-C-003 (audit 2.4): العنوان الوامض + لوحة الطلبات/Realtime + الأوامر
// مستخرجة — نقل حرفي بدون تغيير سلوك
import { useTitleFlash } from '@/components/dashboard/kitchen/use-title-flash';
import { useKitchenOrders } from '@/components/dashboard/kitchen/use-kitchen-orders';
import { useKitchenActions } from '@/components/dashboard/kitchen/use-kitchen-actions';
import { useWakeLock } from '@/components/dashboard/kitchen/use-wake-lock';
import { StationsDialog, type Station } from '@/components/dashboard/kitchen/stations-dialog';
import {
  useKitchenServiceRequests,
  type ServiceRequestRow,
} from '@/components/dashboard/kitchen/use-kitchen-service-requests';

/* ========== Component ========== */

export function KitchenClient({
  projectId,
  projectName,
  currency,
  initialOrders,
  initialServiceRequests = [],
  notificationState,
  initialTickets = [],
  initialStations = [],
  prepStats,
}: {
  projectId: string;
  projectName: string;
  currency: string;
  initialOrders: OrderRow[];
  /** Open «طلب موظف / طلب فاتورة» rows, seeded by the server render. */
  initialServiceRequests?: ServiceRequestRow[];
  /** Server-read alert wiring, shown as a prompt on the screen where a missed order costs money. */
  notificationState?: { telegramLinked: boolean; pushDevices: number };
  /** Phase 2: this shift's prep rounds, seeded by the server render. */
  initialTickets?: TicketWithItems[];
  /** Phase 2b: the active stations, seeded by the server render (empty = one board). */
  initialStations?: Station[];
  /** Today's kitchen numbers, computed from the rounds themselves. */
  prepStats?: {
    tickets: number;
    avg: number | null;
    p90: number | null;
    slowest: { name: string; avg: number; n: number } | null;
  };
}) {
  const [soundOn, setSoundOn] = useState(true);
  const [newOrderCount, setNewOrderCount] = useState(0);
  // These two are rendered on the SERVER as well, so their initial values must be
  // identical on both sides of hydration. They were not: `new Date().toLocaleTimeString(…)`
  // formats in the SERVER's UTC but in the merchant's +03 in the browser (never equal),
  // and `Date.now()` differs by the hydration latency — which also fed the «متأخر»
  // overdue badge. That is React error #418, firing on every KDS load and forcing React
  // to throw away the server HTML for the board. Starting null and filling them in on
  // mount is the fix: server and first client render agree, then the real values land.
  const [time, setTime] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [tab, setTab] = useState<'all' | 'dinein' | 'drivethru' | 'walkin'>('all');
  /** «الصالة» strip: filter the board to one table (null = every table). */
  const [tableFilter, setTableFilter] = useState<string | null>(null);
  /** F2: the order a cook tapped «إلغاء» on — drives the reason dialog. */
  const [cancelTarget, setCancelTarget] = useState<{ id: string; number: number } | null>(null);
  // PROD-04: «تم التسليم» on an order whose guest said «أرسلت التحويل» asks first.
  const [deliverClaim, setDeliverClaim] = useState<{ id: string; number: number } | null>(null);
  // F8 (audit 2026-11-30): the board is a responsive grid of ALL tickets (oldest first), and
  // the stages are now a FILTER (الكل / جديد / تحضير / جاهز), not three fixed columns that left
  // two thirds of a wide screen empty when only one stage had orders.
  const [stageFilter, setStageFilter] = useState<'all' | OrderStatus>('all');
  /** Phase 2b: which station this screen is working ('all' = the whole board). */
  const [station, setStation] = useState<string | 'all'>('all');
  const [stations, setStations] = useState<Station[]>(initialStations);
  const [stationsOpen, setStationsOpen] = useState(false);

  // Deep link from a «طلب جديد» notification: `/dashboard/kitchen?order=<id>`
  // rings that ticket and scrolls it into view once (the client-only read lives
  // in a deferred callback so SSR and the first render agree).
  const [highlightId, setHighlightId] = useState<string | null>(null);
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      try {
        const id = new URLSearchParams(window.location.search).get('order');
        if (id) setHighlightId(id);
      } catch {
        // no URL access — the board simply opens normally
      }
    });
    return () => cancelAnimationFrame(raf);
  }, []);
  useEffect(() => {
    if (!highlightId) return;
    const el = document.querySelector(`[data-order-id="${CSS.escape(highlightId)}"]`);
    el?.scrollIntoView({ block: 'center' });
  }, [highlightId]);
  // A station screen sits on one wall for a whole shift, so the choice survives a reload.
  // The restore runs in a deferred callback (never during render or directly in an effect
  // body): the server HTML and the first client render must agree, and only then may the
  // saved value take over.
  const stationKey = `dokan:kitchen-station:${projectId}`;
  const stationRestored = useRef(false);
  useEffect(() => {
    const saved = window.localStorage.getItem(stationKey);
    const id = window.setTimeout(() => {
      if (saved) setStation(saved);
      stationRestored.current = true;
    }, 0);
    return () => window.clearTimeout(id);
  }, [stationKey]);
  useEffect(() => {
    if (!stationRestored.current) return;
    window.localStorage.setItem(stationKey, station);
  }, [station, stationKey]);
  // A saved station that was deleted or paused must not filter the board to nothing.
  const activeStation =
    station !== 'all' && stations.some((s) => s.id === station) ? station : 'all';
  // A kitchen tablet runs this screen all shift; the dashboard chrome (sidebar, header) is
  // pure overhead at the counter. Fullscreen keeps one surface on the glass (UX-22).
  const [isFull, setIsFull] = useState(false);
  // 629fde6 hid this control below `sm` to shorten the phone header, which left the
  // phone with no way to go fullscreen at all. It is back everywhere it can work:
  // false on iOS Safari, where element fullscreen does not exist and the button
  // would only be a dead target. Server render is `false`, so nothing shifts.
  const [canFullscreen, setCanFullscreen] = useState(false);

  // A kitchen tablet must not dim mid-shift; no-op where the Wake Lock API is absent.
  useWakeLock();

  useEffect(() => {
    const sync = () => setIsFull(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    // Deferred, like the other capability probes here: a synchronous setState in an
    // effect body is a cascade the repo's lint rule refuses.
    const probe = window.setTimeout(() => setCanFullscreen(document.fullscreenEnabled === true), 0);
    return () => {
      window.clearTimeout(probe);
      document.removeEventListener('fullscreenchange', sync);
    };
  }, []);

  const toggleFullscreen = () => {
    try {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen?.();
    } catch {
      // browser refused (iOS Safari has no element fullscreen) — the screen still works
    }
  };

  const { playChime, ensureAudioReady, preloadChime, attachAudioResumeOnInteraction, audioReady } =
    useKitchenAudio();
  // Real connection state — the dot and label below used to be hard-coded.
  const isOnline = useOnline();
  const { flashTitle, clearFlash, syncTitle, resetTitle } = useTitleFlash();

  // Notification helper
  const notifyNewOrder = useCallback((orderNum: number) => {
    if (soundOn) {
      playChime();
      try { navigator.vibrate?.(200); } catch {}
    }
    toast.message('طلب جديد', {
      description: `#${orderNum}`,
    });
    setNewOrderCount((c) => c + 1);
  }, [soundOn, playChime]);

  // FIX-C-003: board state + realtime + polling extracted as-is
  const { orders, setOrders, fullRefresh } = useKitchenOrders({
    projectId,
    initialOrders,
    notifyNewOrder,
  });

  // Offline, the board is a snapshot. «متصل مباشر» alone does not say how old
  // the snapshot is — a cook needs the age to decide whether to trust it.
  // Derived from the rows (max updated_at), not from a fetch timestamp: it is
  // the age of the DATA, survives a reconnect, and needs no state or effect.
  const lastSync = useMemo(() => {
    let newest = 0;
    for (const row of orders as Array<{ updated_at?: string | null }>) {
      const t = row.updated_at ? Date.parse(row.updated_at) : NaN;
      if (Number.isFinite(t) && t > newest) newest = t;
    }
    return newest || null;
  }, [orders]);

  // «طلب موظف / طلب فاتورة» — same chime + badge as a new order, because a
  // customer waiting to be served is exactly as time-critical as a ticket.
  const notifyServiceRequest = useCallback(
    (kind: 'waiter' | 'bill', tableNumber: number | null) => {
      if (soundOn) {
        playChime();
        try { navigator.vibrate?.(200); } catch {}
      }
      toast.message(kind === 'waiter' ? 'طلب موظف' : 'طلب فاتورة', {
        description: tableNumber !== null ? `طاولة ${tableNumber}` : undefined,
      });
      setNewOrderCount((c) => c + 1);
    },
    [soundOn, playChime]
  );

  const {
    requests: serviceRequests,
    resolve: resolveServiceRequest,
    approve: approveServiceRequest,
  } = useKitchenServiceRequests({
      projectId,
      initialRequests: initialServiceRequests,
      onNewRequest: notifyServiceRequest,
    });

  // Clock + tick — كل دقيقة (60s) لأن العرض بالدقائق.
  // The first tick runs immediately so the values are filled the moment we are
  // mounted (no waiting 60s for a clock), and only then can anything time-derived
  // differ from the server HTML — by which point hydration is already done.
  useEffect(() => {
    const tick = () => {
      setTime(
        new Date().toLocaleTimeString('ar-SA-u-nu-latn', {
          hour: '2-digit',
          minute: '2-digit',
          // Pin to the same zone the «آخر تحديث» label and ticket times use, so the
          // header clock can't disagree with them on a device set to another zone.
          timeZone: 'Asia/Bahrain',
        })
      );
      setNow(Date.now());
    };
    tick();
    const id = setInterval(tick, 60000);
    return () => clearInterval(id);
  }, []);

  // Preload chime on mount
  useEffect(() => {
    preloadChime();
    return attachAudioResumeOnInteraction();
  }, [preloadChime, attachAudioResumeOnInteraction]);

  // Flash title when new orders come in
  useEffect(() => {
    if (newOrderCount > 0) {
      flashTitle(newOrderCount);
    } else {
      clearFlash();
    }
    return () => clearFlash();
  }, [newOrderCount, flashTitle, clearFlash]);

  // Sync originalTitle on mount
  useEffect(() => {
    syncTitle();
    return () => resetTitle();
  }, [syncTitle, resetTitle]);

  // Clear new order badge when user interacts with the page
  const clearBadge = useCallback(() => {
    setNewOrderCount(0);
  }, []);

  // ---------- Ticket-level KDS ----------

  // FIX-C-003: advance/deliver/startAll extracted as-is
  const { advanceOrder, deliverOrder, startAll, readyAll } = useKitchenActions({
    orders,
    setOrders,
    fullRefresh,
  });

  // Phase 2: rounds, per-dish ticks and voids. Kept beside the stage actions rather
  // than replacing them — a cook who ticks every dish should not also have to press
  // «جاهز», and a cook on the old board still can.
  const { tickets: roundTickets, byOrder, fire, bump, unbump, voidItem } = useKitchenRounds({
    projectId,
    initialTickets,
  });

  // Phase 2b follow-up — the rounds path owns «جاهز» now, so it must ring the customer's
  // phone too; only the manual stage button used to. The route is called when this tick
  // is the LAST queued dish of the order (the RPC flips the order to ready in that same
  // transaction) and it re-checks the status itself, so a mis-guess costs a 409 and
  // never a false «طلبك جاهز». No extra guard is needed: once that dish is ticked there
  // is no second «last queued dish», and only an explicit unbump can create one again —
  // which is a real «ready» transition and deserves its own alert.
  const onBumpItem = useCallback(
    async (orderId: string, itemId: string) => {
      const queued = (byOrder.get(orderId) ?? [])
        .filter((r) => r.status === 'open')
        .flatMap((r) => r.items)
        .filter((i) => i.state === 'queued');
      const lastDish = queued.length === 1 && queued[0].id === itemId;

      await bump(itemId);

      if (!lastDish) return;
      void fetch('/api/staff/order-ready', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ orderId }),
        keepalive: true,
      }).catch(() => {});
    },
    [bump, byOrder]
  );

  // The docket opens in its own tab, synchronously — a window opened AFTER an await
  // is blocked as a popup by every browser. So: blank tab now, real URL when the RPC
  // answers, and close it if nothing was fired.
  //
  // Phase 2b: firing now returns one ticket PER STATION. The batch route prints them
  // all (a page break between dockets) and filters to the station this screen is
  // working, so the bar's printer does not spit out the grill's paper.
  const fireAndPrint = useCallback(
    async (orderId: string) => {
      const win = window.open('', '_blank');
      const ticketIds = await fire(orderId);
      if (ticketIds.length === 0) {
        win?.close();
        return;
      }
      const q = new URLSearchParams({ ids: ticketIds.slice(0, 12).join(','), print: '1' });
      if (activeStation !== 'all') q.set('station', activeStation);
      if (win) win.location.href = `/ticket/batch?${q.toString()}`;
    },
    [fire, activeStation]
  );

  // ---------- Derived view ----------
  // Perf: memoised on [orders, tab]. The board also re-renders once a minute on
  // the clock tick (the «متأخر» badge needs minute granularity), and rebuilding
  // every ticket + sorting + counting on that tick was pure busywork — the data
  // had not changed.
  const tickets = useMemo(() => orders.map(buildTicket), [orders]);

  const countByTab = useMemo(
    () => ({
      all: tickets.length,
      dinein: tickets.filter((t) => t.order.type === 'dinein').length,
      drivethru: tickets.filter((t) => t.order.type === 'drivethru').length,
      walkin: tickets.filter((t) => t.order.type === 'walkin').length,
    }),
    [tickets]
  );

  const sorted = useMemo(() => {
    const byType = tab === 'all' ? tickets : tickets.filter((t) => (t.order.type ?? null) === tab);
    // Phase 2b: a station board carries the orders that station has work on, plus the
    // orders nobody has fired yet — an unfired order is not routed, so it belongs on
    // every station's screen until someone sends it.
    const filterStation = activeStation === 'all' ? null : activeStation;
    const byStation = byType.filter((t) => belongsToStation(byOrder.get(t.order.id) ?? [], filterStation));
    const visible = tableFilter ? byStation.filter((t) => t.order.table_id === tableFilter) : byStation;
    return [...visible].sort((a, b) => {
      const ra = STAGE_RANK[a.order.status] ?? 0;
      const rb = STAGE_RANK[b.order.status] ?? 0;
      if (ra !== rb) return ra - rb;
      return a.order.created_at.localeCompare(b.order.created_at);
    });
  }, [tickets, tab, tableFilter, activeStation, byOrder]);

  /** The rounds this screen is allowed to see: one station's, or all of them. */
  const roundsFor = useCallback(
    (orderId: string) =>
      roundsForStation(byOrder.get(orderId) ?? [], activeStation === 'all' ? null : activeStation),
    [byOrder, activeStation]
  );

  /** Open tickets per station, counted from the same rows the board shows. */
  const stationCounts = useMemo(() => {
    const byId = new Map<string, number>();
    let all = 0;
    for (const t of roundTickets) {
      if (t.status !== 'open') continue;
      all += 1;
      if (t.station_id) byId.set(t.station_id, (byId.get(t.station_id) ?? 0) + 1);
    }
    return { all, byId };
  }, [roundTickets]);

  /** The tab row: «كل المحطات» first, then the stations in their configured order. */
  const stationTabs = useMemo(
    (): { id: string; name: string; count: number }[] => [
      { id: 'all', name: 'كل المحطات', count: stationCounts.all },
      ...stations.map((s) => ({ id: s.id, name: s.name, count: stationCounts.byId.get(s.id) ?? 0 })),
    ],
    [stations, stationCounts]
  );

  // One pass instead of a filter per stage column.
  const stageBuckets = useMemo(() => {
    const m = new Map<string, typeof sorted>();
    for (const t of sorted) {
      const arr = m.get(t.order.status) ?? [];
      arr.push(t);
      m.set(t.order.status, arr);
    }
    return m;
  }, [sorted]);

  const pendingCount = useMemo(
    () => tickets.filter((t) => t.order.status === 'pending').length,
    [tickets]
  );
  // UX-U15: إحصاء الذروة الحي — عدد قيد التحضير
  const preparingCount = useMemo(
    () => tickets.filter((t) => t.order.status === 'preparing').length,
    [tickets]
  );

  return (
    <div
      className="flex min-h-dvh flex-col bg-[var(--color-bg)] lg:h-dvh lg:min-h-0 lg:overflow-hidden"
      /* audit T1 #20: a click-anywhere handler on a non-interactive div. It only clears a
         local badge - it is not an affordance - so it must not be announced or reachable;
         the explicit non-interactive role says so, and jsx-a11y accepts it. */
      role="presentation"
      onClick={clearBadge}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') clearBadge();
      }}
    >
      {/* Header — Scan Grid: title + tabs + actions */}
      <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 lg:px-5 lg:py-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 lg:flex-col lg:items-start lg:gap-0.5">
          <h1 className="min-w-0 truncate font-display text-body font-bold text-[var(--color-text)]">
            {projectName} — شاشة المطبخ
          </h1>
          {/* Meta stacked UNDER the title: side by side the three blocks made the
              1200px toolbar wrap onto a second row (measured 133px tall). */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span
              role="status"
              aria-live="polite"
              className={`flex items-center gap-1.5 text-caption font-semibold ${
                isOnline ? 'text-[var(--color-text-secondary)]' : 'text-[var(--color-danger)]'
              }`}
            >
              <span
                className={`h-[7px] w-[7px] rounded-full ${
                  isOnline ? 'bg-[var(--color-success)]' : 'bg-[var(--color-danger)]'
                }`}
                aria-hidden="true"
              />
              {isOnline ? 'متصل مباشر' : 'غير متصل — الطلبات ما توصل'}
            </span>
            {/* Today's numbers, from the rounds themselves — a kitchen that is fast
                and a kitchen that feels fast are different claims, and only the first
                is measurable from here. */}
            {prepStats && prepStats.tickets > 0 && prepStats.avg !== null && (
              <span className="hidden text-caption text-[var(--color-text-secondary)] sm:inline">
                اليوم{' '}
                <span className="font-mono font-bold tabular-nums" dir="ltr">
                  {prepStats.tickets}
                </span>{' '}
                تذكرة · متوسط{' '}
                <span className="font-mono font-bold tabular-nums" dir="ltr">
                  {Math.round(prepStats.avg)}
                </span>{' '}
                د
                {prepStats.slowest && prepStats.slowest.n >= 2 ? (
                  <>
                    {' '}
                    · أبطأ طبق{' '}
                    <span className="font-semibold">{prepStats.slowest.name}</span>{' '}
                    <span className="font-mono tabular-nums" dir="ltr">
                      {Math.round(prepStats.slowest.avg)} د
                    </span>
                  </>
                ) : null}
              </span>
            )}
            {lastSync !== null && (
              <span className="hidden text-caption text-[var(--color-text-muted)] sm:inline">
                آخر تحديث{' '}
                <span dir="ltr" className="font-mono tabular-nums">
                  {new Date(lastSync).toLocaleTimeString('en-GB', {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                    // Deterministic across hydration: the server renders in UTC, the
                    // merchant's browser in +03, and without a pinned zone the two HH:MM
                    // strings never match (React #418). Pin to the same zone the analytics
                    // and dashboard clocks already use.
                    timeZone: 'Asia/Bahrain',
                  })}
                </span>
              </span>
            )}
            {/* The wall clock, on the status line at <sm: in the action row it pushed the
                bulk buttons onto a second row (~100px before the first ticket). */}
            <span className="whitespace-nowrap font-mono text-caption tabular-nums text-[var(--color-text-muted)] sm:hidden" dir="ltr">
              {time ?? '--:--'}
            </span>
          </div>
        </div>

        {/* Type tabs: on a phone four tabs took their own 48px row before the first ticket;
            they are now a native select in the actions row (<sm) and stay tabs from sm up. */}
        <nav className="hidden flex-wrap items-center gap-x-4 gap-y-1 text-label sm:flex" aria-label="تصنيف الطلبات">
          {(['all', 'dinein', 'drivethru', 'walkin'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              aria-pressed={tab === t}
              className={`relative inline-flex min-h-12 items-center gap-1.5 whitespace-nowrap font-semibold transition-colors ${
                tab === t
                  ? 'text-[var(--color-text)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]'
              }`}
            >
              {TAB_LABELS[t]}
              <span className="inline-block whitespace-nowrap font-mono text-caption tabular-nums">
                · {countByTab[t]}
              </span>
              {tab === t && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[var(--color-primary)]" />
              )}
            </button>
          ))}
        </nav>

        {/* FIX-A-006: إعلام قارئ الشاشة بوصول طلبات جديدة */}
        <div aria-live="polite" aria-atomic="true" className="sr-only">
          {arabicNewOrders(newOrderCount)}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="تصنيف الطلبات"
            value={tab}
            onChange={(e) => setTab(e.target.value as typeof tab)}
            className="input input-inline min-h-12 text-label font-semibold sm:hidden"
          >
            {(['all', 'dinein', 'drivethru', 'walkin'] as const).map((t) => (
              <option key={t} value={t}>
                {TAB_LABELS[t]} · {countByTab[t]}
              </option>
            ))}
          </select>
          {pendingCount > 0 && (
            <button
              type="button"
              onClick={startAll}
              disabled={!isOnline}
              className="flex min-h-12 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-caption font-bold text-white transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-45 sm:px-4"
            >
              <Zap className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sm:hidden">بدء</span>
              <span className="hidden sm:inline">بدء الكل</span> ({pendingCount})
            </button>
          )}
          {preparingCount > 0 && (
            <button
              type="button"
              onClick={readyAll}
              disabled={!isOnline}
              className="flex min-h-12 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-success-tint)] px-3 text-caption font-bold text-[var(--color-success)] transition-colors hover:bg-[var(--color-success)] hover:text-white disabled:cursor-not-allowed disabled:opacity-45 sm:px-4"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sm:hidden">جاهز</span>
              <span className="hidden sm:inline">جاهز للكل</span> ({preparingCount})
            </button>
          )}
          {/* UX-U15: مؤشر الذروة الحي — مخفي على الهاتف لأن شريط المراحل يعرض العدد نفسه */}
          <span className="hidden items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary-tint)] px-3 py-1.5 text-caption font-bold tabular-nums text-[var(--color-primary)] sm:flex" aria-live="polite">
            تحضير: {preparingCount}
          </span>
          <span className="hidden whitespace-nowrap font-mono text-body tabular-nums text-[var(--color-text-muted)] sm:inline" dir="ltr">
            {time ?? '--:--'}
          </span>
          {/* F7 (audit 2026-11-30): the return trip to the register, next to the shift controls. */}
          {/* Phase 2b: stations are configured where they are felt — the kitchen screen —
              and the button is here (not in the strip) so the FIRST station can be
              created on a board that has none. */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setStationsOpen(true);
            }}
            aria-label="محطات المطبخ"
            title="محطات المطبخ"
            className="hidden min-h-12 min-w-12 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-primary)] sm:flex"
          >
            <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
          </button>
          <Link
            href="/dashboard/pos"
            aria-label="نقطة البيع"
            title="نقطة البيع"
            className="hidden min-h-12 min-w-12 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-primary)] sm:flex"
          >
            <Monitor className="h-5 w-5" />
          </Link>
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFull ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
            aria-pressed={isFull}
            className={`${canFullscreen ? 'flex' : 'hidden'} min-h-12 min-w-12 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]`}
          >
            {isFull ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSoundOn((s) => !s);
            }}
            aria-label={soundOn ? 'كتم الصوت' : 'تفعيل الصوت'}
            aria-pressed={soundOn}
            className="flex min-h-12 min-w-12 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-xs font-semibold text-[var(--color-text-secondary)] transition-colors hover:border-[var(--color-primary)]"
          >
            {soundOn ? (
              <Volume2 className="h-5 w-5" aria-hidden="true" />
            ) : (
              <VolumeX className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (!soundOn) setSoundOn(true);
              playChime();
              toast.success('صوت التنبيه', { description: 'صوت الإشعار يعمل' });
            }}
            title="اختبار الصوت"
            aria-label="اختبار الصوت"
            className="hidden min-h-12 min-w-12 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-xs font-semibold text-[var(--color-text-secondary)] transition-colors hover:border-[var(--color-success)] sm:flex"
          >
            <BellRing className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Phase 2b — the kitchen split, and the place it is configured. Hidden entirely
          when the shop has no stations: a café must never meet a concept it does not
          need. The counts are OPEN tickets, derived from the same rows the board shows,
          so the tabs cannot drift from the cards. */}
      {stations.length > 0 && (
        <div className="flex items-center gap-2 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-1 lg:px-5">
          <nav
            aria-label="محطات المطبخ"
            className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
            style={{ scrollbarWidth: 'none' }}
          >
            {stationTabs.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStation(s.id)}
                aria-pressed={activeStation === s.id}
                className={`relative inline-flex min-h-12 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-sm)] px-3 text-label font-bold transition-colors ${
                  activeStation === s.id
                    ? 'bg-[var(--color-primary-tint)] text-[var(--color-primary)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]'
                }`}
              >
                {s.name}
                <span className="font-mono text-caption tabular-nums" dir="ltr">
                  {s.count}
                </span>
              </button>
            ))}
          </nav>
        </div>
      )}

      {/* A cold-booted board has a suspended AudioContext: the first order
          arrives silently. Ask for the one tap that unlocks it, and disappear
          the moment the context is running (or the cook muted the board). */}
      {soundOn && !audioReady && (
        <div className="flex items-center justify-between gap-3 border-b border-[var(--color-warn)]/30 bg-[var(--color-warn-tint)] px-4 py-2 text-caption font-semibold text-[var(--color-warn)] lg:px-6">
          {/* One row on a phone: the full sentence wrapped to two lines and pushed the
              button onto its own row (116px before the first ticket). */}
          <span className="min-w-0 text-start">
            <span className="sm:hidden">صوت الطلبات معطّل</span>
            <span className="hidden sm:inline">
              صوت الطلبات معطّل حتى أول لمسة — الطلب الأول ممكن يوصلك صامت.
            </span>
          </span>
          <button
            type="button"
            onClick={() => {
              ensureAudioReady();
              playChime();
            }}
            className="min-h-12 shrink-0 rounded-[var(--radius-md)] bg-[var(--color-warn)] px-3 text-caption font-bold text-white"
          >
            تفعيل الصوت
          </button>
        </div>
      )}

      {/* Service requests — «طلب موظف / طلب فاتورة» from the table menu.
          A customer waiting to be served is as time-critical as a ticket, so
          this sits above the board (and rings the same chime). */}
      {serviceRequests.length > 0 && (
        <section
          className="border-b border-[var(--color-border)] bg-[var(--color-primary-tint)] px-5 py-3"
          aria-label="طلبات الخدمة"
        >
          <div className="mb-2 flex items-center gap-2">
            <h2 className="flex items-center gap-1.5 text-label font-bold text-[var(--color-text)]">
              <Bell className="h-4 w-4" aria-hidden="true" />
              طلبات الخدمة
            </h2>
            <span className="rounded-full border border-[var(--color-primary)] px-2 py-0.5 text-caption font-bold tabular-nums text-[var(--color-primary)]">
              {serviceRequests.length}
            </span>
          </div>
          <ul className="flex gap-2.5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
            {serviceRequests.map((r) => (
              <li
                key={r.id}
                className="flex min-w-[220px] shrink-0 items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-primary)] bg-[var(--color-surface)] px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-label font-bold text-[var(--color-text)]">
                    {r.type === 'waiter' ? 'طلب موظف' : 'طلب فاتورة'}
                  </p>
                  <p className="text-caption font-semibold text-[var(--color-text-secondary)]">
                    طاولة{' '}
                    <span dir="ltr" className="tabular-nums">
                      {String(r.tables?.number ?? '—').padStart(2, '0')}
                    </span>
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {/* A bill is the customer's REQUEST: nothing reaches their screen until
                      a staff member accepts it here. «تم» used to sit next to
                      «قبول الفاتورة» as the FILLED button, so a tap on it resolved the
                      request with approved_at NULL — the guest was told «الفاتورة عند
                      الكاشير» and the bill never appeared. A bill therefore offers ONE
                      action at a time: accept, then (once accepted) «تم». */}
                  {serviceRequestAction(r.type, r.approved_at) === 'accept' ? (
                    <button
                      type="button"
                      onClick={() => void approveServiceRequest(r.id)}
                      className="min-h-12 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-4 text-caption font-bold text-white transition-colors hover:bg-[var(--color-primary-hover)]"
                    >
                      <Eye className="h-4 w-4" aria-hidden="true" />
                      قبول الفاتورة
                    </button>
                  ) : (
                    <>
                      {r.type === 'bill' ? (
                        <span className="inline-flex min-h-12 items-center rounded-[var(--radius-md)] border border-[var(--color-primary)] px-3 text-caption font-bold text-[var(--color-primary)]">
                          مقبولة
                        </span>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => void resolveServiceRequest(r.id)}
                        className="min-h-12 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-4 text-caption font-bold text-white transition-colors hover:bg-[var(--color-primary-hover)]"
                      >
                        <Check className="h-4 w-4" aria-hidden="true" />
                        تم
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {notificationState && (
        <NotificationsBanner
          telegramLinked={notificationState.telegramLinked}
          pushDevices={notificationState.pushDevices}
        />
      )}

      {/* F8 (audit 2026-11-30): stage FILTER at every width, not a jump control for three
          columns. The counts are from the live buckets, so a cook sees «جديد 07» at a glance. */}
      <nav
        className="sticky top-16 z-[var(--z-sticky)] flex gap-1 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-4"
        aria-label="تصفية الطلبات حسب الحالة"
      >
        {([
          ['all', 'الكل', sorted.length],
          ['pending', STAGE_TAB_LABELS.pending, stageBuckets.get('pending')?.length ?? 0],
          ['preparing', STAGE_TAB_LABELS.preparing, stageBuckets.get('preparing')?.length ?? 0],
          ['ready', STAGE_TAB_LABELS.ready, stageBuckets.get('ready')?.length ?? 0],
        ] as const).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            onClick={() => setStageFilter(key as 'all' | OrderStatus)}
            aria-pressed={stageFilter === key}
            className={`relative flex min-h-[48px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap text-label font-bold transition-colors ${
              stageFilter === key ? 'text-[var(--color-text)]' : 'text-[var(--color-text-muted)]'
            }`}
          >
            {label}
            <span className="inline-block font-mono text-caption tabular-nums">
              · {String(count).padStart(2, '0')}
            </span>
            {stageFilter === key && (
              <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[var(--color-primary)]" />
            )}
          </button>
        ))}
      </nav>

      {/* The hall strip is a desktop/tablet tool: on a phone the board needs its
          first ticket as high as possible. */}
      <div className="hidden sm:block">
        <KitchenTablesStrip
          projectId={projectId}
          currency={currency}
          selected={tableFilter}
          onSelect={setTableFilter}
        />
      </div>

      {/* F8: a responsive grid of the visible tickets — 1 per row on a phone, 2 on a tablet,
          3 on a laptop, 4 on a wide kitchen display. Oldest first (sorted already orders by
          stage rank then created_at). */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 lg:p-5">
        {sorted.length === 0 ? (
          <div className="flex min-h-[40vh] w-full flex-col items-center justify-center rounded-[var(--radius-md)] border border-dashed border-[var(--color-border)] text-[var(--color-text-tertiary)]">
            <Inbox className="h-7 w-7" aria-hidden="true" />
            <span className="mt-2 text-label">بانتظار الطلبات…</span>
            <span className="mt-1 text-caption">الطلب الجديد يظهر هنا تلقائيًا</span>
          </div>
        ) : (() => {
          const visible =
            stageFilter === 'all' ? sorted : (stageBuckets.get(stageFilter) ?? []);
          return visible.length === 0 ? (
            <div className="flex min-h-[30vh] w-full flex-col items-center justify-center rounded-[var(--radius-md)] border border-dashed border-[var(--color-border)] text-[var(--color-text-secondary)]">
              <Radio className="h-5 w-5" aria-hidden="true" />
              <span className="mt-2 text-caption">ما فيه طلبات بهذه الحالة</span>
            </div>
          ) : (
            <div className="grid auto-rows-min grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {visible.map((t) => (
                <KitchenTicket
                  key={t.order.id}
                  ticket={t}
                  highlighted={t.order.id === highlightId}
                  now={now}
                  onStart={() => advanceOrder(t.order.id, 'preparing', 'preparing')}
                  rounds={roundsFor(t.order.id)}
                  stationMode={activeStation !== 'all'}
                  onFire={() => fireAndPrint(t.order.id)}
                  onBump={(itemId) => void onBumpItem(t.order.id, itemId)}
                  onUnbump={unbump}
                  onVoidItem={voidItem}
                  onReady={() => advanceOrder(t.order.id, 'ready', 'ready')}
                  onDeliver={() =>
                    // PROD-04: a «أرسلت التحويل» claim asks «تأكيد وصول المبلغ» first.
                    needsPaymentConfirm(t.order)
                      ? setDeliverClaim({ id: t.order.id, number: t.order.order_number })
                      : deliverOrder(t.order.id)
                  }
                  onCancel={() => setCancelTarget({ id: t.order.id, number: t.order.order_number })}
                  disabled={!isOnline}
                />
              ))}
            </div>
          );
        })()}
      </div>

      {cancelTarget && (
        <CancelOrderDialog
          orderId={cancelTarget.id}
          orderNumber={cancelTarget.number}
          onClose={() => setCancelTarget(null)}
          onCancelled={() => setCancelTarget(null)}
        />
      )}

      {deliverClaim && (
        <Modal title="تأكيد وصول المبلغ" onClose={() => setDeliverClaim(null)}>
          <p className="mb-3 text-small text-[var(--color-text-secondary)]">
            الزبون يقول إنه حوّل المبلغ (طلب #<span dir="ltr">{deliverClaim.number}</span>). تأكدت إن
            المبلغ وصل الحساب؟
          </p>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              className="btn btn-primary min-h-[52px]"
              onClick={() => {
                const id = deliverClaim.id;
                setDeliverClaim(null);
                deliverOrder(id);
              }}
            >
              إي، وصل
            </button>
            <button
              type="button"
              className="btn btn-ghost min-h-[48px]"
              onClick={() => setDeliverClaim(null)}
            >
              لاحقًا — راجع الحساب
            </button>
          </div>
        </Modal>
      )}

      {stationsOpen && (
        <StationsDialog
          projectId={projectId}
          onClose={() => setStationsOpen(false)}
          onChanged={(next) => {
            setStations(next);
            // A deleted or paused station must not leave the board filtered to nothing.
            setStation((current) =>
              current !== 'all' && !next.some((s) => s.id === current) ? 'all' : current
            );
          }}
        />
      )}
    </div>
  );
}
