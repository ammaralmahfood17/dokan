/**
 * Which sitting does a bill request belong to?
 *
 * The bill is served by /api/public/service-request-status?id=<request>, and the
 * request is stored with a `table_id` and a `created_at` — there is no session id
 * on it. The bill must be the sitting that was open AT THE MOMENT OF THE REQUEST:
 *
 *  - "the newest open session" is wrong after the table is released. The staff
 *    tap «تم», the session closes (auto or manual), the guest reloads, and the
 *    lookup found no open session and fell back to EVERY order the table ever
 *    had — a settled 2.8 BHD table answered 56.6 BHD.
 *  - a new guest's session opened after the request must never answer the old
 *    guest's bill either.
 *
 * So a session qualifies only when `opened_at <= requestAt` and it has not closed
 * before the request (`closed_at is null` or `closed_at >= requestAt`). No
 * qualifying session means NO bill (an empty list), never the table's history.
 *
 * Pure, so the rule is proven without a database.
 */

export type BillSession = {
  opened_at: string;
  closed_at: string | null;
};

/**
 * The session that was open at `requestCreatedAt`, or null when the request sits
 * in a gap between sittings. Sessions do not overlap, so the latest qualifying
 * `opened_at` is the one; an unparseable timestamp is never a match.
 */
export function pickBillSession<T extends BillSession>(
  sessions: readonly T[] | null | undefined,
  requestCreatedAt: string
): T | null {
  const at = Date.parse(requestCreatedAt);
  if (!Number.isFinite(at)) return null;

  let winner: T | null = null;
  let winnerOpenedAt = -Infinity;

  for (const session of sessions ?? []) {
    const opened = Date.parse(session.opened_at);
    if (!Number.isFinite(opened) || opened > at) continue;

    const closed = session.closed_at === null ? Infinity : Date.parse(session.closed_at);
    if (Number.isNaN(closed) || closed < at) continue;

    if (opened > winnerOpenedAt) {
      winner = session;
      winnerOpenedAt = opened;
    }
  }

  return winner;
}

/**
 * The order rows that belong to that sitting: from its open stamp, and up to its
 * close stamp when it has one. Keeping the close bound is what stops a closed
 * sitting's bill from absorbing the next guest's orders.
 */
export function sessionOrderBounds(session: BillSession): { from: string; to: string | null } {
  return { from: session.opened_at, to: session.closed_at };
}
