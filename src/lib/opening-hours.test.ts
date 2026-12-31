import { describe, expect, it } from 'vitest';
import {
  daysLabel,
  formatPeriod,
  isOpenAt,
  isValidPeriods,
  localDayAndMinutes,
  parseOpeningHours,
  todayHoursSummary,
  type OpeningHours,
} from './opening-hours';

/**
 * PROD-02a — the shop's clock is Asia/Bahrain (UTC+3, no DST). 2026-12-31 is a
 * Thursday (day 4). Instants below are written in UTC so the conversion is explicit:
 *   Bahrain 09:00 = 06:00Z · 23:00 = 20:00Z · Fri 01:00 = Dec 31 22:00Z.
 */
const THU = 4;
const FRI = 5;
const at = (iso: string) => new Date(iso);
const hours = (periods: OpeningHours['periods']): OpeningHours => ({ periods });

describe('parseOpeningHours', () => {
  it('null / garbage ⇒ null (no hours = always open)', () => {
    expect(parseOpeningHours(null)).toBeNull();
    expect(parseOpeningHours(undefined)).toBeNull();
    expect(parseOpeningHours('nope')).toBeNull();
    expect(parseOpeningHours({})).toBeNull();
    expect(parseOpeningHours({ periods: 'x' })).toBeNull();
  });

  it('drops invalid periods and sorts/dedupes the days', () => {
    const parsed = parseOpeningHours({
      periods: [
        { days: [5, 4, 4], open: '09:00', close: '23:00' },
        { days: [], open: '09:00', close: '23:00' }, // no days
        { days: [1], open: '09:00', close: '09:00' }, // zero-length
        { days: [1], open: '25:00', close: '23:00' }, // bad time
        { days: [9], open: '09:00', close: '10:00' }, // day out of range
        { days: [0], open: '10:00', close: '02:00' }, // crosses midnight — valid
      ],
    });
    expect(parsed?.periods).toEqual([
      { days: [4, 5], open: '09:00', close: '23:00' },
      { days: [0], open: '10:00', close: '02:00' },
    ]);
  });
});

describe('isOpenAt — the shop clock, not the device clock', () => {
  const weekday = hours([{ days: [THU], open: '09:00', close: '23:00' }]);

  it('no hours configured ⇒ always open', () => {
    expect(isOpenAt(null, at('2026-12-31T03:00:00Z'))).toBe(true);
    expect(isOpenAt({ periods: [] }, at('2026-12-31T03:00:00Z'))).toBe(true);
  });

  it('open inside the period, closed at both edges', () => {
    expect(isOpenAt(weekday, at('2026-12-31T05:59:00Z'))).toBe(false); // 08:59 Bahrain
    expect(isOpenAt(weekday, at('2026-12-31T06:00:00Z'))).toBe(true); // 09:00
    expect(isOpenAt(weekday, at('2026-12-31T19:59:00Z'))).toBe(true); // 22:59
    expect(isOpenAt(weekday, at('2026-12-31T20:00:00Z'))).toBe(false); // 23:00
  });

  it('another weekday is closed', () => {
    expect(isOpenAt(weekday, at('2027-01-01T09:00:00Z'))).toBe(false); // Friday 12:00
  });

  it('crosses midnight: Thursday 20:00 → Friday 02:00', () => {
    const night = hours([{ days: [THU], open: '20:00', close: '02:00' }]);
    expect(isOpenAt(night, at('2026-12-31T16:59:00Z'))).toBe(false); // Thu 19:59
    expect(isOpenAt(night, at('2026-12-31T17:00:00Z'))).toBe(true); // Thu 20:00
    expect(isOpenAt(night, at('2026-12-31T22:30:00Z'))).toBe(true); // Fri 01:30
    expect(isOpenAt(night, at('2026-12-31T22:59:00Z'))).toBe(true); // Fri 01:59
    expect(isOpenAt(night, at('2026-12-31T23:00:00Z'))).toBe(false); // Fri 02:00
    expect(isOpenAt(night, at('2027-01-01T18:00:00Z'))).toBe(false); // Fri 21:00 (not a listed day)
  });

  it('several periods a day: the midday break is closed', () => {
    const split = hours([
      { days: [THU], open: '09:00', close: '12:00' },
      { days: [THU], open: '16:00', close: '22:00' },
    ]);
    expect(isOpenAt(split, at('2026-12-31T07:00:00Z'))).toBe(true); // 10:00
    expect(isOpenAt(split, at('2026-12-31T10:00:00Z'))).toBe(false); // 13:00 — the break
    expect(isOpenAt(split, at('2026-12-31T14:00:00Z'))).toBe(true); // 17:00
    expect(isOpenAt(split, at('2026-12-31T19:30:00Z'))).toBe(false); // 22:30
  });
});

describe('labels', () => {
  it('formatPeriod is a plain en dash', () => {
    expect(formatPeriod({ open: '09:00', close: '23:00' })).toBe('09:00 – 23:00');
  });

  it('todayHoursSummary: today’s periods, or «اليوم مغلق», or null when always open', () => {
    const h = hours([
      { days: [THU], open: '09:00', close: '12:00' },
      { days: [THU], open: '16:00', close: '22:00' },
      { days: [FRI], open: '10:00', close: '23:00' },
    ]);
    expect(todayHoursSummary(h, at('2026-12-31T08:00:00Z'))).toBe('اليوم: 09:00 – 12:00 · 16:00 – 22:00');
    expect(todayHoursSummary(h, at('2027-01-02T08:00:00Z'))).toBe('اليوم مغلق'); // Saturday
    expect(todayHoursSummary(null, at('2026-12-31T08:00:00Z'))).toBeNull();
  });

  it('daysLabel + isValidPeriods', () => {
    expect(daysLabel([4, 5])).toBe('الخميس · الجمعة');
    expect(isValidPeriods([{ days: [4], open: '09:00', close: '23:00' }])).toBe(true);
    expect(isValidPeriods([{ days: [], open: '09:00', close: '23:00' }])).toBe(false);
    expect(isValidPeriods([{ days: [4], open: '09:00', close: '09:00' }])).toBe(false);
  });

  it('localDayAndMinutes converts the UTC instant to the Bahrain clock', () => {
    expect(localDayAndMinutes(at('2026-12-31T22:30:00Z'))).toEqual({ day: FRI, minutes: 90 }); // Fri 01:30
    expect(localDayAndMinutes(at('2026-12-31T06:00:00Z'))).toEqual({ day: THU, minutes: 540 }); // Thu 09:00
  });
});
