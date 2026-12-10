// Phase 2b — the rules that decide what a station board shows, kept pure so they can be
// asserted without a DOM. The board is the one screen a cook stares at for a whole shift:
// showing a dish on the wrong station is how it gets cooked twice or not at all.

export type RoutedRound = { station_id: string | null };

/**
 * The rounds one station may see. `null` = «كل المحطات», which returns every round.
 * A round with `station_id = null` belongs to the single board and therefore only shows
 * when the whole board is asked for — never on a named station.
 */
export function roundsForStation<T extends RoutedRound>(rounds: T[], stationId: string | null): T[] {
  if (stationId === null) return rounds;
  return rounds.filter((r) => r.station_id === stationId);
}

/**
 * Does an order belong on this station's board?
 *
 *  • nothing fired yet → YES, on every station: an unrouted order is nobody's work yet,
 *    and hiding it would let an order sit invisible until someone thought to look at the
 *    «all» tab. Whoever fires it is the one who routes it.
 *  • otherwise → only if one of its rounds is this station's.
 */
export function belongsToStation(rounds: RoutedRound[], stationId: string | null): boolean {
  if (stationId === null) return true;
  if (rounds.length === 0) return true;
  return rounds.some((r) => r.station_id === stationId);
}
