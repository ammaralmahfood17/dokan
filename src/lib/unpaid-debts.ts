import { currencyDecimals, money } from '@/lib/utils';
import type { OrderType } from '@/lib/types';

/**
 * One unpaid consumption order as the receivables screen reads it.
 * `tables` is the embedded to-one row (Supabase returns an object, not an array).
 */
export type UnpaidOrder = {
  id: string;
  order_number: number;
  guest_id: string | null;
  guest_label: string | null;
  total_amount: number;
  created_at: string;
  table_id: string | null;
  type: OrderType;
  tables: { number: number } | null;
};

/** A customer's (or a single anonymous order's) outstanding balance. */
export type DebtGroup = {
  key: string;
  label: string;
  total: number;
  orders: UnpaidOrder[];
  tables: number[];
  oldestAt: string;
  latestAt: string;
};

/**
 * Group unpaid orders into "who owes what".
 *
 * The grouping key is the device guest id when present — two people called
 * «أحمد» at different tables must not be merged — and a single order otherwise.
 * The label is display only; it is never a key. Totals are rounded with the
 * project currency, and the list is ordered by the OLDEST debt first, which is
 * the order a merchant chases them in.
 */
export function groupUnpaidDebts(orders: readonly UnpaidOrder[], currency: string): DebtGroup[] {
  const decimals = currencyDecimals(currency);
  const groups = new Map<string, DebtGroup>();

  for (const order of orders) {
    const amount = Number(order.total_amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    const key = order.guest_id ? `guest:${order.guest_id}` : `order:${order.id}`;
    const existing = groups.get(key);
    const tableNumber = order.tables?.number ?? null;

    if (existing) {
      existing.orders.push(order);
      existing.total = money(existing.total + amount, decimals);
      if (tableNumber !== null && !existing.tables.includes(tableNumber)) {
        existing.tables.push(tableNumber);
      }
      if (order.created_at < existing.oldestAt) existing.oldestAt = order.created_at;
      if (order.created_at > existing.latestAt) existing.latestAt = order.created_at;
      continue;
    }

    groups.set(key, {
      key,
      label: (order.guest_label ?? '').trim() || `طلب #${order.order_number}`,
      total: money(amount, decimals),
      orders: [order],
      tables: tableNumber === null ? [] : [tableNumber],
      oldestAt: order.created_at,
      latestAt: order.created_at,
    });
  }

  return [...groups.values()].sort((a, b) =>
    a.oldestAt === b.oldestAt ? b.total - a.total : a.oldestAt < b.oldestAt ? -1 : 1
  );
}

/** A session order as the split-bill view reads it. */
export type SplitOrder = {
  id: string;
  guest_id: string | null;
  guest_label: string | null;
  total_amount: number;
  paid_at: string | null;
  status: string;
};

/** One person's share of a table session. */
export type GuestBill = {
  key: string;
  label: string;
  total: number;
  paid: number;
  unpaid: number;
  ordersCount: number;
  /** Orders still unpaid — what a "collect this person" tap pays. */
  unpaidOrderIds: string[];
};

/**
 * Split ONE table session by person.
 *
 * Grouping is by device guest id when present. Orders without one fall back to
 * the display name *within this session* (the only signal a shared table gives),
 * and then to the order itself. Two different guests on one table therefore stay
 * apart whenever their phones minted separate ids — which every QR order does.
 */
export function splitGuestBills(orders: readonly SplitOrder[], currency: string): GuestBill[] {
  const decimals = currencyDecimals(currency);
  const bills = new Map<string, GuestBill>();

  for (const order of orders) {
    if (order.status === 'cancelled') continue;
    const amount = Number(order.total_amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    const label = (order.guest_label ?? '').trim();
    // No identity at all (a POS sale): one «بدون اسم» bucket for the session,
    // never one row per order.
    const key = order.guest_id
      ? `guest:${order.guest_id}`
      : label
        ? `label:${label}`
        : 'anonymous';

    const bill = bills.get(key) ?? {
      key,
      label: label || 'بدون اسم',
      total: 0,
      paid: 0,
      unpaid: 0,
      ordersCount: 0,
      unpaidOrderIds: [],
    };

    bill.total = money(bill.total + amount, decimals);
    bill.ordersCount += 1;
    if (order.paid_at) {
      bill.paid = money(bill.paid + amount, decimals);
    } else {
      bill.unpaid = money(bill.unpaid + amount, decimals);
      bill.unpaidOrderIds.push(order.id);
    }
    bills.set(key, bill);
  }

  return [...bills.values()];
}
