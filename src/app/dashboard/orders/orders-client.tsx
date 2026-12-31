'use client';

// Orders list — the merchant's read-only view of the day's orders.
//
// Architecture review 2026-10-13 (wave 4): this file was 608 lines mixing the
// Bahrain day arithmetic, the filter/sort/search rules, four refresh cadences,
// paging and the whole list markup. It is now composition only:
//
//   lib/order-filters.ts                  the rules (pure, unit-tested)
//   components/dashboard/orders/
//     use-orders-feed.ts                  state, paging, realtime
//     orders-toolbar.tsx                  day nav + search + sort
//     orders-filter-chips.tsx             status chips with live counts
//     order-card.tsx                      one compact row
//     order-detail-sheet.tsx              the read-only detail
//
// Nothing about the behaviour changed — the comments that explain WHY (day
// boundary, hasMore, the header coming from a full-day read, the three refresh
// cadences) moved with the code they explain.
import { useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { WifiOff } from 'lucide-react';
import { ServiceRequestsStrip } from '@/components/dashboard/service-requests-strip';
import {
  useKitchenServiceRequests,
  type ServiceRequestRow,
} from '@/components/dashboard/kitchen/use-kitchen-service-requests';
import { PageHeader } from '@/components/ui/page-header';
import { Money } from '@/components/ui/money';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { PullToRefresh } from '@/components/ui/pull-to-refresh';
import { formatDateDisplay } from '@/components/ui/date-field';
import { useOrdersFeed, type OrderRow } from '@/components/dashboard/orders/use-orders-feed';
import { OrdersToolbar } from '@/components/dashboard/orders/orders-toolbar';
import { OrdersFilterChips } from '@/components/dashboard/orders/orders-filter-chips';
import { OrderCard } from '@/components/dashboard/orders/order-card';
import { OrderDetailSheet } from '@/components/dashboard/orders/order-detail-sheet';

export function OrdersClient({
  projectId,
  currency,
  initialOrders,
  initialRequests = [],
  dayEndHour = 0,
}: {
  projectId: string;
  currency: string;
  initialOrders: OrderRow[];
  /** Open «طلب موظف / طلب فاتورة» rows, seeded by the server render. */
  initialRequests?: ServiceRequestRow[];
  dayEndHour?: number;
}) {
  const feed = useOrdersFeed({ projectId, initialOrders, dayEndHour });
  // The customer's requests arrive here the same instant they hit the kitchen
  // board (realtime INSERT + toast); «قبول الفاتورة» is what pushes the bill to
  // the guest's phone, so this screen must not miss it.
  const requests = useKitchenServiceRequests({
    projectId,
    initialRequests,
    onNewRequest: (kind, tableNumber) => {
      toast.message(kind === 'waiter' ? 'طلب موظف' : 'طلب فاتورة', {
        description: tableNumber !== null ? `طاولة ${tableNumber}` : undefined,
      });
    },
  });
  // The sheet holds an ID, not a row: a realtime status change must land inside
  // the open sheet. The snapshot is only the fallback for the moment the chosen
  // order drops out of the current filter.
  const [selected, setSelected] = useState<{ id: string; snapshot: OrderRow } | null>(null);
  const selectedOrder = selected
    ? (feed.filtered.find((o) => o.id === selected.id) ?? selected.snapshot)
    : null;

  return (
    <div className="page">
      <PullToRefresh onRefresh={() => void feed.refresh()}>
        <PageHeader
          title="الطلبات"
          description="متابعة مباشرة · الحالة تتحدث من شاشة المطبخ"
          descriptionClassName="hidden sm:block"
          action={
            <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2">
              <span className="text-caption text-[var(--color-text-secondary)]">مبيعات اليوم</span>
              <Money amount={feed.dayTotal} currency={currency} className="text-body font-bold" />
              <span className="hidden text-caption text-[var(--color-text-secondary)] sm:inline">
                · {formatDateDisplay(feed.dateKey)}
              </span>
            </div>
          }
        />

        {feed.realtimeOffline && (
          <div
            role="status"
            className="mb-4 flex items-center gap-2 rounded-[var(--radius-md)] border border-[color-mix(in_srgb,var(--color-danger)_25%,transparent)] bg-[var(--color-danger-tint)] px-3 py-2 text-small font-semibold text-[var(--color-danger)]"
          >
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            انقطع الاتصال المباشر — تحديث تلقائي كل 15 ثانية
          </div>
        )}

        <ServiceRequestsStrip
          requests={requests.requests}
          onApprove={requests.approve}
          onResolve={requests.resolve}
        />

        <OrdersToolbar
          dateKey={feed.dateKey}
          onSelectDate={feed.selectDate}
          onSelectDayOffset={feed.selectDayOffset}
          query={feed.query}
          onQueryChange={feed.setQuery}
          sortBy={feed.sortBy}
          onSortChange={feed.setSortBy}
        />

        <OrdersFilterChips
          filter={feed.filter}
          counts={feed.counts}
          onFilterChange={feed.setFilter}
        />

        {!feed.filtered.length ? (
          <EmptyState
            title="ما فيه طلبات في هذا اليوم"
            description={feed.isToday ? 'أول طلب بيظهر هنا مباشرة.' : 'جرب اختيار يوم آخر.'}
            /* An empty day is the moment a merchant asks «وش أسوي الحين؟» — the
               answer (open the POS) is one tap away instead of a sidebar hunt. */
            action={
              feed.isToday ? (
                <Link href="/dashboard/pos" className="btn btn-primary min-h-12">
                  افتح نقطة البيع
                </Link>
              ) : undefined
            }
          />
        ) : (
          <ul className="space-y-2">
            {feed.filtered.map((order) => (
              <li key={order.id}>
                <OrderCard
                  order={order}
                  currency={currency}
                  onOpen={(o) => setSelected({ id: o.id, snapshot: o })}
                />
              </li>
            ))}
          </ul>
        )}

        {/* تحميل المزيد — صفحة تالية (50/صفحة).
            FIX-PAGE-003: gated on the RAW loaded span, never on `filtered`.
            Keying it on the filtered list made the button unreachable under any
            rare filter (12 «مسلّم» out of 100 → 12 < 50 → never renders), which
            silently capped the merchant at page 1 of that filter. */}
        {feed.hasMore && (
          <div className="mt-5 flex justify-center">
            <Button
              variant="secondary"
              onClick={() => void feed.loadMore()}
              disabled={feed.loadingMore}
            >
              {feed.loadingMore ? 'جاري التحميل…' : 'تحميل المزيد'}
            </Button>
          </div>
        )}
      </PullToRefresh>

      {selectedOrder && (
        <OrderDetailSheet
          order={selectedOrder}
          currency={currency}
          onClose={() => setSelected(null)}
          // The sheet keeps rendering its `order` prop; without this the edited
          // quantities and total stayed on screen until an unrelated refresh.
          onEdited={() => void feed.refresh()}
        />
      )}
    </div>
  );
}
