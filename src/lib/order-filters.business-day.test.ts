import { describe, expect, it } from 'vitest';
import { bahrainDayStart, businessDateKey, dayRange } from './order-filters';

/**
 * A shop that trades past midnight (`projects.day_end_hour`) keeps ONE trading day.
 *
 * Audit 2026-12-27: the orders page used plain Bahrain midnight, so at 01:30 a café that
 * closes at 03:00 was shown «today» — a day that had barely started — while the till was
 * still finishing yesterday. These tests pin the arithmetic to `business_date()`.
 */
describe('trading day with day_end_hour', () => {
  // 22:30 UTC = 01:30 in Bahrain, the day after the calendar date below.
  const instant = new Date('2026-12-27T22:30:00Z');

  it('assigns a 01:30 sale to the previous trading date when the day ends at 03:00', () => {
    expect(businessDateKey(instant, 3)).toBe('2026-12-27');
    // …and to the calendar date when the shop closes at midnight.
    expect(businessDateKey(instant, 0)).toBe('2026-12-28');
  });

  it('opens the trading day at the shop’s closing hour, not at midnight', () => {
    const { start, end } = dayRange('2026-12-27', 3);
    expect(start.toISOString()).toBe('2026-12-27T00:00:00.000Z'); // 03:00 Bahrain
    expect(end.getTime() - start.getTime()).toBe(24 * 60 * 60 * 1000);
  });

  it('keeps the plain midnight window when no close time is set', () => {
    const { start } = dayRange('2026-12-27', 0);
    expect(start.toISOString()).toBe('2026-12-26T21:00:00.000Z');
  });

  it('puts the 01:30 order inside the trading day the page defaults to', () => {
    const key = businessDateKey(instant, 3);
    const { start, end } = dayRange(key, 3);
    expect(instant.getTime()).toBeGreaterThanOrEqual(start.getTime());
    expect(instant.getTime()).toBeLessThan(end.getTime());
  });

  it('the server’s «today» is the start of that same trading day', () => {
    expect(bahrainDayStart(instant, 3).toISOString()).toBe('2026-12-27T00:00:00.000Z');
    expect(bahrainDayStart(instant, 0).toISOString()).toBe('2026-12-27T21:00:00.000Z');
  });
});
