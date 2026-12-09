'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildTicket,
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
  Inbox,
  Maximize2,
  Minimize2,
  Monitor,
  Radio,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import type { OrderStatus } from '@/lib/types';
import { arabicNewOrders } from '@/lib/arabic';

/* ========== FIX-C-002: Audio System (extracted hook) ========== */
import { NotificationsBanner } from '@/components/dashboard/notifications-banner';
import { useKitchenAudio } from '@/components/dashboard/kitchen/use-kitchen-audio';
import { useOnline } from '@/components/ui/use-online';
// FIX-C-002: بطاقة الطلب مستخرجة
import { KitchenTicket } from '@/components/dashboard/kitchen/kitchen-ticket';
import { useKitchenRounds, type TicketWithItems } from '@/components/dashboard/kitchen/use-kitchen-rounds';
import { KitchenTablesStrip } from '@/components/dashboard/kitchen/kitchen-tables-strip';
import { CancelOrderDialog } from '@/components/dashboard/orders/cancel-order-dialog';
// FIX-C-003 (audit 2.4): العنوان الوامض + لوحة الطلبات/Realtime + الأوامر
// مستخرجة — نقل حرفي بدون تغيير سلوك
import { useTitleFlash } from '@/components/dashboard/kitchen/use-title-flash';
import { useKitchenOrders } from '@/components/dashboard/kitchen/use-kitchen-orders';
import { useKitchenActions } from '@/components/dashboard/kitchen/use-kitchen-actions';
import { useWakeLock } from '@/components/dashboard/kitchen/use-wake-lock';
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
  // F8 (audit 2026-11-30): the board is a responsive grid of ALL tickets (oldest first), and
  // the stages are now a FILTER (الكل / جديد / تحضير / جاهز), not three fixed columns that left
  // two thirds of a wide screen empty when only one stage had orders.
  const [stageFilter, setStageFilter] = useState<'all' | OrderStatus>('all');
  // A kitchen tablet runs this screen all shift; the dashboard chrome (sidebar, header) is
  // pure overhead at the counter. Fullscreen keeps one surface on the glass (UX-22).
  const [isFull, setIsFull] = useState(false);

  // A kitchen tablet must not dim mid-shift; no-op where the Wake Lock API is absent.
  useWakeLock();

  useEffect(() => {
    const sync = () => setIsFull(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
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

  const { requests: serviceRequests, resolve: resolveServiceRequest } =
    useKitchenServiceRequests({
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
  const { byOrder, fire, bump, unbump, voidItem } = useKitchenRounds({
    projectId,
    initialTickets,
  });

  // The docket opens in its own tab, synchronously — a window opened AFTER an await
  // is blocked as a popup by every browser. So: blank tab now, real URL when the RPC
  // answers, and close it if nothing was fired.
  const fireAndPrint = useCallback(
    async (orderId: string) => {
      const win = window.open('', '_blank');
      const ticketId = await fire(orderId);
      if (!ticketId) {
        win?.close();
        return;
      }
      if (win) win.location.href = `/ticket/${ticketId}?print=1`;
    },
    [fire]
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
    const visible = tableFilter ? byType.filter((t) => t.order.table_id === tableFilter) : byType;
    return [...visible].sort((a, b) => {
      const ra = STAGE_RANK[a.order.status] ?? 0;
      const rb = STAGE_RANK[b.order.status] ?? 0;
      if (ra !== rb) return ra - rb;
      return a.order.created_at.localeCompare(b.order.created_at);
    });
  }, [tickets, tab, tableFilter]);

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
          </div>
        </div>

        <nav className="flex flex-wrap items-center gap-x-4 gap-y-1 text-label" aria-label="تصنيف الطلبات">
          {(['all', 'dinein', 'drivethru', 'walkin'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              aria-pressed={tab === t}
              className={`relative inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap font-semibold transition-colors ${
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
          {pendingCount > 0 && (
            <button
              type="button"
              onClick={startAll}
              disabled={!isOnline}
              className="flex min-h-11 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-caption font-bold text-white transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Zap className="h-3.5 w-3.5" aria-hidden="true" />
              بدء الكل ({pendingCount})
            </button>
          )}
          {preparingCount > 0 && (
            <button
              type="button"
              onClick={readyAll}
              disabled={!isOnline}
              className="flex min-h-11 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-success-tint)] px-4 text-caption font-bold text-[var(--color-success)] transition-colors hover:bg-[var(--color-success)] hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              جاهز للكل ({preparingCount})
            </button>
          )}
          {/* UX-U15: مؤشر الذروة الحي — مخفي على الهاتف لأن شريط المراحل يعرض العدد نفسه */}
          <span className="hidden items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary-tint)] px-3 py-1.5 text-caption font-bold tabular-nums text-[var(--color-primary)] sm:flex" aria-live="polite">
            تحضير: {preparingCount}
          </span>
          <span className="whitespace-nowrap font-mono text-body tabular-nums text-[var(--color-text-muted)]" dir="ltr">
            {time ?? '--:--'}
          </span>
          {/* F7 (audit 2026-11-30): the return trip to the register, next to the shift controls. */}
          <Link
            href="/dashboard/pos"
            aria-label="نقطة البيع"
            title="نقطة البيع"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
          >
            <Monitor className="h-5 w-5" />
          </Link>
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFull ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
            aria-pressed={isFull}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] transition-colors hover:border-[var(--color-primary)]"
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
            className="flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-xs font-semibold text-[var(--color-text-secondary)] transition-colors hover:border-[var(--color-primary)]"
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
            className="flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-xs font-semibold text-[var(--color-text-secondary)] transition-colors hover:border-[var(--color-success)]"
          >
            <BellRing className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* A cold-booted board has a suspended AudioContext: the first order
          arrives silently. Ask for the one tap that unlocks it, and disappear
          the moment the context is running (or the cook muted the board). */}
      {soundOn && !audioReady && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-warn)]/30 bg-[var(--color-warn-tint)] px-4 py-2 text-caption font-semibold text-[var(--color-warn)] lg:px-6">
          <span>صوت الطلبات معطّل حتى أول لمسة — الطلب الأول ممكن يوصلك صامت.</span>
          <button
            type="button"
            onClick={() => {
              ensureAudioReady();
              playChime();
            }}
            className="min-h-11 rounded-[var(--radius-md)] bg-[var(--color-warn)] px-3 text-caption font-bold text-white"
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
                <button
                  type="button"
                  onClick={() => void resolveServiceRequest(r.id)}
                  className="min-h-11 shrink-0 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-4 text-caption font-bold text-white transition-colors hover:bg-[var(--color-primary-hover)]"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  تم
                </button>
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

      <KitchenTablesStrip
        projectId={projectId}
        currency={currency}
        selected={tableFilter}
        onSelect={setTableFilter}
      />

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
                  now={now}
                  onStart={() => advanceOrder(t.order.id, 'preparing', 'preparing')}
                  rounds={byOrder.get(t.order.id) ?? []}
                  onFire={() => fireAndPrint(t.order.id)}
                  onBump={bump}
                  onUnbump={unbump}
                  onVoidItem={voidItem}
                  onReady={() => advanceOrder(t.order.id, 'ready', 'ready')}
                  onDeliver={() => deliverOrder(t.order.id)}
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
    </div>
  );
}
