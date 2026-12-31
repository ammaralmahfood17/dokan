'use client';

import { ChevronLeft } from 'lucide-react';
import { Money, Num } from '@/components/ui/money';
import { StatusBadge } from '@/components/ui/badge';
import { ORDER_TYPE_LABELS } from '@/lib/types';
import { carSummary } from '@/lib/car-pickup';
import { BAHRAIN_TZ } from '@/lib/order-filters';
import type { OrderRow } from '@/components/dashboard/orders/use-orders-feed';

/** Pieces (not lines) on the order — what the kitchen will actually make. */
export function orderItemCount(order: OrderRow): number {
  return (order.order_items ?? []).reduce((sum, item) => sum + Number(item.quantity || 0), 0);
}

/** Clock time in Bahrain, Latin numerals — the SAME hour on server and browser. */
export function formatOrderTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('ar-BH-u-nu-latn', {
    timeZone: BAHRAIN_TZ,
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Full date + time — the detail sheet has room, the row does not. */
export function formatOrderDateTime(iso: string): string {
  return new Date(iso).toLocaleString('ar-BH-u-nu-latn', {
    timeZone: BAHRAIN_TZ,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * One order as a compact ROW (v2.0): number, table, item count, total, status
 * and time on a single tap target. The read-only detail (stepper, lines, notes)
 * moved into `OrderDetailSheet` — the list used to print every line under every
 * order, so a busy day was a wall of text to scroll through before reaching the
 * second order.
 *
 * The row is a <button> because it IS an action: the old <article> was
 * unreachable by keyboard.
 */
export function OrderCard({
  order,
  currency,
  onOpen,
}: {
  order: OrderRow;
  currency: string;
  onOpen: (order: OrderRow) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(order)}
      className="card flex min-h-[68px] w-full items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-[var(--color-hover)]"
      data-order-number={order.order_number}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Num className="font-display text-body font-bold text-[var(--color-text)]">#{order.order_number}</Num>
          <StatusBadge status={order.status} />
          {/* PROD-02b: the customer tapped «وصلت» — the car is parked, hand it over. */}
          {order.arrived_at ? (
            <span className="inline-flex items-center rounded-[var(--radius-sm)] bg-[var(--color-success-tint)] px-1.5 py-0.5 text-caption font-bold text-[var(--color-success)]">
              وصل للسيارة
            </span>
          ) : null}
          {/* PROD-04: the guest said he transferred — the money is NOT recorded yet. */}
          {order.payment_claimed_at && !order.paid_at ? (
            <span className="inline-flex items-center rounded-[var(--radius-sm)] bg-[var(--color-primary-tint)] px-1.5 py-0.5 text-caption font-bold text-[var(--color-primary)]">
              قال حوّل
            </span>
          ) : null}
        </div>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-small text-[var(--color-text-secondary)]">
          <span>
            {order.tables ? (
              <>
                طاولة <Num>{order.tables.number}</Num>
              </>
            ) : (
              ORDER_TYPE_LABELS[order.type]
            )}
            {order.guest_label ? (
              <>
                <span aria-hidden="true"> · </span>
                <span className="font-semibold text-[var(--color-text)]">{order.guest_label}</span>
              </>
            ) : null}
            {/* PROD-02b: the car, so staff can match it in the lot. */}
            {carSummary(order.car_plate, order.car_description) ? (
              <>
                <span aria-hidden="true"> · </span>
                <span>{carSummary(order.car_plate, order.car_description)}</span>
              </>
            ) : null}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <Num>{orderItemCount(order)}</Num> صنف
          </span>
          <span aria-hidden="true">·</span>
          <Num>{formatOrderTime(order.created_at)}</Num>
        </p>
      </div>

      <Money
        amount={Number(order.total_amount)}
        currency={currency}
        className="shrink-0 text-body font-bold text-[var(--color-text)]"
      />
      <ChevronLeft
        className="h-5 w-5 shrink-0 text-[var(--color-text-secondary)] rtl:-scale-x-100"
        aria-hidden="true"
      />
    </button>
  );
}
