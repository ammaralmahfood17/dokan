import { describe, expect, it } from 'vitest';
import { belongsToStation, roundsForStation } from './kitchen-stations';

const BAR = 'bar-station';
const GRILL = 'grill-station';

const round = (station_id: string | null, n = 1) => ({ station_id, round: n });

describe('roundsForStation', () => {
  it('returns every round for the whole board', () => {
    const rounds = [round(BAR), round(GRILL), round(null)];
    expect(roundsForStation(rounds, null)).toEqual(rounds);
  });

  it("returns only that station's rounds — the bar never reads the grill's paper", () => {
    const bar = round(BAR, 1);
    const grill = round(GRILL, 1);
    expect(roundsForStation([bar, grill], BAR)).toEqual([bar]);
  });

  it('never puts an unrouted (stationless) round on a named station', () => {
    expect(roundsForStation([round(null)], BAR)).toEqual([]);
  });

  it('keeps order and does not mutate the input', () => {
    const rounds = [round(BAR, 2), round(GRILL, 1), round(BAR, 1)];
    const copy = [...rounds];
    expect(roundsForStation(rounds, BAR)).toEqual([rounds[0], rounds[2]]);
    expect(rounds).toEqual(copy);
  });
});

describe('belongsToStation', () => {
  it('shows everything on the whole board', () => {
    expect(belongsToStation([], null)).toBe(true);
    expect(belongsToStation([round(GRILL)], null)).toBe(true);
  });

  it('shows an unfired order on every station — nobody has routed it yet', () => {
    expect(belongsToStation([], BAR)).toBe(true);
    expect(belongsToStation([], GRILL)).toBe(true);
  });

  it('shows an order on the station that has work on it', () => {
    const rounds = [round(BAR), round(GRILL)];
    expect(belongsToStation(rounds, BAR)).toBe(true);
    expect(belongsToStation(rounds, GRILL)).toBe(true);
  });

  it('hides an order from a station with no round in it', () => {
    expect(belongsToStation([round(GRILL)], BAR)).toBe(false);
  });

  it('does not count a stationless round as any named station', () => {
    expect(belongsToStation([round(null)], BAR)).toBe(false);
  });
});
