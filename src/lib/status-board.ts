// Phase 3 — what the pickup board shows, decided by a pure function so the rules can
// be asserted without a screen. Two sections only (spec 85 R-4.1), newest ready first
// (the customer who just walked in reads the top), oldest wait first (a fair queue).

export type BoardOrder = {
  order_number: number;
  status: string;
  ready_at: string | null;
  created_at: string;
};

export type BoardState = {
  /** Ready numbers, newest first. */
  ready: number[];
  /** Still-being-prepared numbers, oldest first. */
  preparing: number[];
};

/**
 * @param nowMs callers pass the SERVER's clock; the board must not trust a device that
 *              has been asleep on a wall for three days.
 */
export function shapeBoard(rows: BoardOrder[], ttlMinutes: number, nowMs: number): BoardState {
  const ttlMs = ttlMinutes * 60_000;
  const ready: { n: number; at: number }[] = [];
  const preparing: { n: number; at: number }[] = [];

  for (const row of rows) {
    if (row.status === 'ready') {
      // No stamp = we cannot prove how long it has been waiting, so it does not go up.
      // Showing an unstamped number forever is worse than dropping one.
      if (!row.ready_at) continue;
      const at = Date.parse(row.ready_at);
      if (!Number.isFinite(at) || nowMs - at > ttlMs) continue;
      ready.push({ n: row.order_number, at });
      continue;
    }
    // `pending` is an order the shop has accepted but not started: from the customer's
    // side that is «قيد التحضير», and hiding it would make a paid order invisible.
    if (row.status === 'pending' || row.status === 'preparing') {
      const at = Date.parse(row.created_at);
      preparing.push({ n: row.order_number, at: Number.isFinite(at) ? at : 0 });
    }
  }

  ready.sort((a, b) => b.at - a.at || b.n - a.n);
  preparing.sort((a, b) => a.at - b.at || a.n - b.n);
  return { ready: ready.map((r) => r.n), preparing: preparing.map((p) => p.n) };
}

/** Board numbers are zero-padded so widths stay stable on a TV (spec 85 §5). */
export function boardNumber(n: number): string {
  return String(n).padStart(3, '0');
}
