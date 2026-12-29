/**
 * The table's bill, built from the orders the customer can see.
 *
 * The shop owns the moment a bill becomes public: a «طلب فاتورة» is a REQUEST,
 * and nothing is shown to the customer until a staff member accepts it. This
 * module is the arithmetic behind that screen — pure, so it is proven without a
 * browser, and shared by the route that serves it and the tests that pin it.
 *
 * Money rules it must keep:
 *  - the order's own `total_amount` is authoritative; the lines are the detail.
 *    A bill whose lines do not add up to the total is worse than no bill, so the
 *    line maths reuses the same shape the pricing library writes: quantity ×
 *    (unit price + priced addons).
 *  - cancelled orders are not on the bill.
 *  - a paid order stays on the bill (it was eaten) but not in «المتبقي».
 */

export type BillLineInput = {
  product_name?: string | null;
  quantity?: number | string | null;
  unit_price?: number | string | null;
  addons?: { name?: string | null; price?: number | string | null }[] | null;
};

export type BillOrderInput = {
  total_amount?: number | string | null;
  paid_at?: string | null;
  status?: string | null;
  order_items?: BillLineInput[] | null;
};

export type BillLine = {
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
};

export type BillSummary = {
  /** One row per distinct dish+price, in the order they were ordered. */
  lines: BillLine[];
  /** Sum of the orders — the number the customer pays. */
  total: number;
  /** The part of `total` that has not been collected yet. */
  unpaid: number;
  /** How many orders this bill is made of. */
  orderCount: number;
};

/** Money is numeric(10,3) in the database; keep every figure on that grid. */
function money(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function num(value: number | string | null | undefined): number {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** A unit's price includes the addons the customer chose — same as the pricing library. */
function unitWithAddons(item: BillLineInput): number {
  const addons = Array.isArray(item.addons) ? item.addons : [];
  return money(
    num(item.unit_price) + addons.reduce((sum, a) => sum + num(a?.price), 0)
  );
}

export function summarizeBill(orders: BillOrderInput[] | null | undefined): BillSummary {
  const rows = Array.isArray(orders) ? orders : [];

  const lines: BillLine[] = [];
  const index = new Map<string, number>();
  let total = 0;
  let unpaid = 0;
  let orderCount = 0;

  for (const order of rows) {
    if (!order || order.status === 'cancelled') continue;
    orderCount += 1;

    const orderTotal = money(num(order.total_amount));
    total = money(total + orderTotal);
    if (!order.paid_at) unpaid = money(unpaid + orderTotal);

    for (const item of Array.isArray(order.order_items) ? order.order_items : []) {
      const quantity = Math.floor(num(item?.quantity));
      if (quantity <= 0) continue;
      const unitPrice = unitWithAddons(item);
      const name = (item?.product_name ?? '').trim() || 'صنف';
      const key = `${name}|${unitPrice}`;
      const at = index.get(key);
      if (at !== undefined) {
        const existing = lines[at];
        lines[at] = {
          ...existing,
          quantity: existing.quantity + quantity,
          total: money(existing.total + unitPrice * quantity),
        };
        continue;
      }
      index.set(key, lines.length);
      lines.push({ name, quantity, unitPrice, total: money(unitPrice * quantity) });
    }
  }

  return { lines, total, unpaid, orderCount };
}
