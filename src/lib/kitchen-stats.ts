// Prep-time numbers, derived from the rounds themselves instead of counters.
//
// Pure on purpose: the kitchen board's "today" strip is the one number a manager
// will quote in a meeting, so the arithmetic gets tests rather than a place inside
// a server component where nothing can reach it.

export type ServedTicket = { id: string; fired_at: string; served_at: string | null };
export type DoneItem = { name: string; done_at: string | null; ticket_id: string };

export type PrepStats = {
  tickets: number;
  avg: number | null;
  p90: number | null;
  slowest: { name: string; avg: number; n: number } | null;
};

const minutes = (from: string, to: string) =>
  (new Date(to).getTime() - new Date(from).getTime()) / 60000;

export function summarizePrep(tickets: ServedTicket[], items: DoneItem[]): PrepStats {
  // A served ticket with no `served_at` is a data bug, not a zero-minute ticket:
  // counting it would flatter the average.
  const durations = tickets
    .filter((t) => t.served_at)
    .map((t) => minutes(t.fired_at, t.served_at as string))
    .filter((m) => Number.isFinite(m) && m >= 0)
    .sort((a, b) => a - b);

  const firedById = new Map(tickets.map((t) => [t.id, t.fired_at]));

  const byDish = new Map<string, { total: number; n: number }>();
  for (const it of items) {
    const fired = firedById.get(it.ticket_id);
    if (!fired || !it.done_at) continue;
    const m = minutes(fired, it.done_at);
    if (!Number.isFinite(m) || m < 0) continue;
    const cur = byDish.get(it.name) ?? { total: 0, n: 0 };
    cur.total += m;
    cur.n += 1;
    byDish.set(it.name, cur);
  }

  // A dish ordered once is not "the slowest dish", it is one data point. The caller
  // may still show it, but the ranking needs a second order to mean anything.
  const slowest =
    [...byDish.entries()]
      .map(([name, v]) => ({ name, avg: v.total / v.n, n: v.n }))
      .filter((d) => d.n >= 2)
      .sort((a, b) => b.avg - a.avg)[0] ?? null;

  return {
    tickets: durations.length,
    avg: durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : null,
    // Nearest-rank p90: the 90th-percentile ticket as experienced, never a synthetic
    // interpolation between two real ones.
    p90:
      durations.length > 0
        ? durations[Math.min(durations.length - 1, Math.floor(durations.length * 0.9))]
        : null,
    slowest,
  };
}
