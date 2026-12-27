'use client';

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { countStatuses, sumDaySales, type StatusCounts } from '@/lib/order-stats';
import { usePostgresSubscription } from '@/lib/realtime/use-postgres-subscription';
import {
  PAGE_SIZE,
  businessDateKey,
  dayRange,
  filterOrders,
  shiftDateKey,
  sortOrders,
  toDateKey,
  type OrderFilter,
  type SortKey,
} from '@/lib/order-filters';
import type { Order, OrderItem, OrderStatus } from '@/lib/types';

export type OrderRow = Order & {
  tables?: { number: number; slug: string } | null;
  order_items?: OrderItem[];
};

/**
 * Everything stateful behind the orders page: the paged reads, the full-day
 * header figures, the realtime subscription and the three refresh cadences.
 *
 * WHY THIS EXISTS (architecture review 2026-10-13, wave 4): this is the half of
 * `orders-client.tsx` that could not be unit-tested while it sat inside the
 * component. The rules it applies are in `lib/order-filters.ts` (pure, tested);
 * this hook is the wiring, and the component below it is only markup.
 *
 * THREE cadences, on purpose — each closes a hole the others leave:
 *   - realtime event  → 500ms-debounced refresh (the fast path)
 *   - 15s poll        → only while the channel is NOT live
 *   - 60s heartbeat   → always, because a socket can connect and then stall,
 *                       firing neither CHANNEL_ERROR nor CLOSED
 */
export function useOrdersFeed({
  projectId,
  initialOrders,
  dayEndHour = 0,
}: {
  projectId: string;
  initialOrders: OrderRow[];
  /** `projects.day_end_hour`: a shop that trades past midnight keeps one shift. */
  dayEndHour?: number;
}) {
  const [orders, setOrders] = useState(initialOrders);
  const [filter, setFilter] = useState<OrderFilter>('all');
  // التاريخ المعروض — يوم العمل افتراضيًا (التقويم مقيد بـ max=يوم العمل)
  const [dateKey, setDateKey] = useState(() => businessDateKey(new Date(), dayEndHour));
  // بحث فوري — رقم الطلب / اسم المنتج / طاولة
  const [query, setQuery] = useState('');
  // FIX-P-002: تأجيل الفلترة — لا تحجب الـ main thread أثناء الكتابة
  const deferredQuery = useDeferredValue(query);
  // تحميل المزيد — إزاحة للصفحة التالية (50/صفحة)
  const [loadingMore, setLoadingMore] = useState(false);
  // فرز: أحدث / أقدم / أعلى مبلغ
  const [sortBy, setSortBy] = useState<SortKey>('newest');

  const isToday = dateKey === businessDateKey(new Date(), dayEndHour);
  const mountedRef = useRef(false);

  // FIX-PAGE-001 (2026-09-26) + FIX-PAGE-002/003/004 (2026-09-28):
  //
  // `loaded` is the ONE source of truth for "how far the merchant has paged".
  // A plain refresh used to re-query only .range(0,49) and REPLACE state, so
  // every realtime event (and the 60s heartbeat) silently threw away pages 2+.
  // It now re-reads the loaded span, and everything else derives from it:
  //
  //   hasMore   — derived, never stored. It used to be state written by TWO
  //               disagreeing rules (loadMore: `data.length === 50`, refresh:
  //               `data.length >= span`), so a page landing exactly on the page
  //               size left it true forever and the merchant clicked into empty
  //               pages. React's ref lint also rejects reading a ref in render,
  //               which is why this is plain state and not a ref.
  //   the gate   — keyed on `loaded`, NEVER on `filtered`. The old
  //               `hasMore && filtered.length >= 50` made the button
  //               unreachable under any rare filter (12 «مسلّم» out of 100 →
  //               12 < 50 → never rendered), silently capping that view at
  //               page 1.
  //   dayTotal / counts — from a separate full-day read (dayStats), not from
  //               the loaded page, so a busy day no longer under-reports.
  //
  // Two holders, one value: `loaded` is state (the render reads it for hasMore),
  // `loadedRef` is the same value for async callbacks that must NOT re-create
  // on every page. React's ref lint rejects reading a ref DURING render, which
  // is exactly the split we need — state for render, ref for the callback.
  const [loaded, setLoaded] = useState(initialOrders.length);
  // Proven end-of-day. Without it the button survived on `dayTotal === 0` (stats
  // not loaded yet) and kept offering a page that comes back empty — the exact
  // «nothing happens when I tap» report.
  const [exhausted, setExhausted] = useState(false);
  const loadedRef = useRef(initialOrders.length);

  /** Write both holders. Never touch one without the other. */
  const setLoadedCount = useCallback((n: number) => {
    loadedRef.current = n;
    setLoaded(n);
  }, []);

  // FIX-PAGE-004 (2026-09-28): مبيعات اليوم and the status chips were computed
  // from the LOADED rows, so on a busy day the header total under-reported and
  // the chips counted only the pages fetched so far. A lean second read
  // (id,status,total_amount only — no order_items/tables blobs) returns the
  // whole day for ~90 bytes per order, so the header is now exact. It is a
  // separate fetch on purpose: the main list is paged, the header is not.
  const [dayStats, setDayStats] = useState<{ total: number; counts: StatusCounts }>(() => ({
    total: sumDaySales(initialOrders),
    counts: countStatuses(initialOrders),
  }));

  // A full page is not proof of more: the last page can be short, and the button
  // then stayed forever (tapping it fetched nothing). The day total comes from the
  // full-day count; before it arrives, fall back to the old rule.
  const dayTotal = dayStats.counts.all;
  const hasMore =
    loaded >= PAGE_SIZE && !exhausted && (dayTotal === 0 || loaded < dayTotal);

  // Every read is stamped: a slower answer for the PREVIOUS day must never paint
  // the day the merchant just picked.
  const requestSeq = useRef(0);
  const dateKeyRef = useRef(dateKey);
  useEffect(() => {
    dateKeyRef.current = dateKey;
  }, [dateKey]);

  // `stamp` is the caller's requestSeq. Stats used to be the ONE read the stamp
  // did not cover: two overlapping stats queries resolved out of order and the
  // loser painted «مبيعات اليوم» with the other day's figure.
  const refreshDayStats = useCallback(
    async (key?: string, stamp?: number) => {
      const { start, end } = dayRange(key ?? dateKey, dayEndHour);
      const supabase = createClient();
      // Two columns only. `order_items(*)` and `tables(*)` are the heavy part
      // of the orders row and the header needs neither — measured live at
      // ~90 bytes/order for this shape vs the full row.
      const { data } = await supabase
        .from('orders')
        .select('status,total_amount,paid_at')
        .eq('project_id', projectId)
        .is('service_type', null)
        .gte('created_at', start.toISOString())
        .lt('created_at', end.toISOString());
      if (!data) return;
      if (stamp !== undefined && stamp !== requestSeq.current) return;
      setDayStats({
        total: sumDaySales(data as { status: OrderStatus; total_amount: number }[]),
        counts: countStatuses(
          data as { status: OrderStatus; paid_at?: string | null; total_amount?: number | string }[]
        ),
      });
    },
    [projectId, dateKey, dayEndHour]
  );

  // Every read is stamped. Two date taps overlap (Yesterday's slower response can
  // land AFTER Today's) and the loser used to overwrite the winner: the toolbar
  // said one day while the rows and the «مبيعات اليوم» figure were another day's.
  const refresh = useCallback(
    async (key?: string, append = false) => {
      const seq = requestSeq.current + 1;
      requestSeq.current = seq;
      const target = key ?? dateKey;
      const { start, end } = dayRange(target, dayEndHour);
      const supabase = createClient();
      // A different day starts fresh; the same day re-reads what was loaded.
      // Read through the ref, not `loaded`: `refresh` must keep a STABLE
      // identity because the realtime channel below depends on it, and
      // resubscribing on every appended page would drop live events. The ref
      // is never read during render (react-hooks/refs rejects that), only
      // inside this async callback, which is where it belongs.
      const span = key && key !== dateKey ? PAGE_SIZE : Math.max(PAGE_SIZE, loadedRef.current);
      const { data } = await supabase
        .from('orders')
        .select('*, tables(number, slug), order_items(*)')
        .eq('project_id', projectId)
        .is('service_type', null) // null = real order (not waiter/bill)
        .gte('created_at', start.toISOString())
        .lt('created_at', end.toISOString())
        .order('created_at', { ascending: false })
        .range(0, span - 1);
      // A newer request started while this one was in flight: its answer is the
      // truth for the selected day, so drop this one instead of painting it.
      if (seq !== requestSeq.current) return;
      if (data) {
        setOrders((prev) => {
          // When appending, merge by id (realtime may have added rows).
          if (!append) return data as unknown as OrderRow[];
          const byId = new Map(prev.map((o) => [o.id, o]));
          for (const o of data as unknown as OrderRow[]) byId.set(o.id, o);
          return [...byId.values()];
        });
        setLoadedCount(data.length);
        setExhausted(data.length < PAGE_SIZE);
        void refreshDayStats(target, seq);
      }
    },
    [projectId, dateKey, dayEndHour, refreshDayStats, setLoadedCount]
  );

  const loadMore = useCallback(async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    // Same stamp as `refresh`: a page-2 read for Today that lands after a tap on
    // «أمس» used to inject Today's rows into Yesterday's list (and set the
    // loaded count), because only `refresh` was guarded.
    const seq = requestSeq.current;
    const target = dateKey;
    const { end, start } = dayRange(target, dayEndHour);
    const supabase = createClient();
    // Offset from the ref so a burst of clicks can't reuse a stale closure.
    // (React batches, so `loadingMore` only flips on the next render; the ref
    // is already correct by then, which is the point of having both.)
    const from = loadedRef.current;
    // Under a CHIP FILTER the pages are read unfiltered (day, newest first), so
    // page 2 of «جديد» could hold no pending rows: the merchant tapped «تحميل
    // المزيد» and nothing happened, while the button stayed forever. A chip means
    // «show me the rest of THAT status», so one tap finishes the day (bounded to
    // 500 rows — a café's business day is far below that) and the button leaves
    // once the day is fully loaded.
    const span =
      filter === 'all' ? PAGE_SIZE : Math.min(500, Math.max(PAGE_SIZE, dayTotal - from));
    const { data } = await supabase
      .from('orders')
      .select('*, tables(number, slug), order_items(*)')
      .eq('project_id', projectId)
      .is('service_type', null)
      .gte('created_at', start.toISOString())
      .lt('created_at', end.toISOString())
      .order('created_at', { ascending: false })
      .range(from, from + span - 1);
    if (seq !== requestSeq.current || target !== dateKeyRef.current) {
      // Audit 2026-12-27 §11: this returned with the spinner still on, so «تحميل المزيد» stayed
      // disabled for the rest of the session — one tap on «أمس» while a page was in flight was
      // enough to kill the button permanently.
      setLoadingMore(false);
      return;
    }
    if (data) {
      const rows = data as unknown as OrderRow[];
      // Merge inside the updater, against the LATEST state: the old version built
      // the map from the `orders` captured at click time, so any row that arrived
      // through realtime while this page was in flight was dropped from the list
      // (the status chips still counted it — the merchant saw a row vanish).
      setOrders((prev) => {
        const byId = new Map(prev.map((o) => [o.id, o]));
        for (const o of rows) byId.set(o.id, o);
        return [...byId.values()];
      });
      setLoadedCount(from + rows.length);
      if (rows.length === 0) setExhausted(true);
    }
    void refreshDayStats(target, seq);
    setLoadingMore(false);
  }, [loadingMore, dateKey, projectId, filter, dayTotal, refreshDayStats, setLoadedCount, dayEndHour]);

  // الخادم (Vercel = UTC) والآن يجلب نطاق يوم البحرين نفسه الذي يجلبه المتصفح
  // المحلي (+03) — فالعرض صحيح من أول paint. تبقى إعادة الجلب هذه شبكة أمان
  // لوقت مستخدم خارج +03 (لا يطابق نطاق المتصفح).
  useEffect(() => {
    if (mountedRef.current) return;
    mountedRef.current = true;
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // تاريخ محدد (تقويم) — يجلب مباشرة
  const selectDate = useCallback(
    (key: string) => {
      setDateKey(key);
      void refresh(key);
    },
    [refresh]
  );

  // اليوم / أمس — إزاحة من اليوم الحالي
  const selectDayOffset = useCallback(
    (offsetDays: number) => {
      // إزاحة على مفتاح يوم البحرين نفسه، لا على تاريخ الجهاز: `new Date()` +
      // setDate يحسب على يوم المتصفح، فجهاز خارج +03 يعطي مفتاحًا مزحزحًا.
      const key = shiftDateKey(businessDateKey(new Date(), dayEndHour), offsetDays);
      setDateKey(key);
      void refresh(key);
    },
    [refresh, dayEndHour]
  );

  // Realtime — تحديث تلقائي لطلبات اليوم فقط (الأيام السابقة ثابتة:
  // ما يجي أحد يغيّر طلبات أمس أثناء عرضها)
  // The offline banner is DERIVED from the channel status, not mirrored into state: a setState in an
  // effect is a cascading render (this repo's lint rule) and a second source of truth.

  // Realtime through the shared hook: the session token is attached to the socket BEFORE the
  // channel opens (see use-postgres-subscription.ts for the 27s end-to-end measurement that made
  // this necessary). The old version here stopped its fallback poll on SUBSCRIBED and only
  // restarted it on CHANNEL_ERROR/CLOSED — and a subscription authorized as `anon` reports
  // SUBSCRIBED while delivering nothing, so the page could sit stale with the poll switched off.
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onOrdersEvent = useCallback(() => {
    if (!isToday) return;
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => void refresh(), 500);
  }, [isToday, refresh]);

  const realtimeStatus = usePostgresSubscription(
    `orders-${projectId}`,
    [{ table: 'orders', handler: onOrdersEvent }],
    true,
    // Events emitted while the socket was down are not replayed, so a reconnect re-reads the
    // page instead of trusting a screen that predates the gap (audit 2026-12-27).
    onOrdersEvent
  );

  // The poll now follows the hook's status: fast while the channel is not live, gone once it is.
  const realtimeOffline = realtimeStatus === 'error';

  useEffect(() => {
    if (realtimeStatus === 'live') return;
    const poll = setInterval(() => {
      if (isToday) void refresh();
    }, 15_000);
    return () => clearInterval(poll);
  }, [realtimeStatus, isToday, refresh]);

  // A slow heartbeat regardless of socket health: a socket that connects and then stalls fires
  // neither CHANNEL_ERROR nor CLOSED, and this is what keeps the page from freezing in that case.
  useEffect(() => {
    const heartbeat = setInterval(() => {
      if (isToday) void refresh();
    }, 60_000);
    return () => {
      clearInterval(heartbeat);
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    };
  }, [isToday, refresh]);

  /** The rows the list renders — chip + search, then the chosen sort. */
  const filtered = useMemo(
    () => sortOrders(filterOrders(orders, { filter, query: deferredQuery }), sortBy),
    [orders, filter, deferredQuery, sortBy]
  );

  return {
    // data
    filtered,
    // header figures come from the full-day read, never the loaded page
    dayTotal: dayStats.total,
    counts: dayStats.counts,
    // paging
    hasMore,
    loadingMore,
    loadMore,
    refresh,
    // day selection
    dateKey,
    isToday,
    selectDate,
    selectDayOffset,
    // controls
    filter,
    setFilter,
    query,
    setQuery,
    sortBy,
    setSortBy,
    // connection
    realtimeOffline,
  };
}
