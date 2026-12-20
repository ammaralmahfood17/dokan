import { describe, expect, it } from 'vitest';
import { businessDateFor } from './business-day';

describe('businessDateFor', () => {
  it('is the Bahrain calendar date at an ordinary hour', () => {
    // 21:30 UTC = 00:30 next day in Bahrain.
    expect(businessDateFor(0, new Date('2026-12-19T21:30:00Z'))).toBe('2026-12-20');
  });

  it('keeps a shift past midnight on the previous day when day_end_hour is set', () => {
    // 01:30 in Bahrain on the 20th, rollover at 03:00 → still the 19th.
    expect(businessDateFor(3, new Date('2026-12-19T22:30:00Z'))).toBe('2026-12-19');
    // 03:30 in Bahrain → the 20th.
    expect(businessDateFor(3, new Date('2026-12-20T00:30:00Z'))).toBe('2026-12-20');
  });

  it('treats a missing setting as midnight', () => {
    expect(businessDateFor(undefined, new Date('2026-12-19T21:30:00Z'))).toBe('2026-12-20');
    expect(businessDateFor(null, new Date('2026-12-19T20:59:00Z'))).toBe('2026-12-19');
  });
});
