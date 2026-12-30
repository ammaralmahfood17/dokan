import { describe, expect, it } from 'vitest';
import {
  BUSY_ETA_MINUTES,
  MAX_ETA_MINUTES,
  FALLBACK_MINUTES_PER_ORDER,
  aheadLine,
  remainingMinutes,
  waitEstimate,
} from './wait-estimate';

describe('waitEstimate', () => {
  it('promises the measured prep time when nobody is ahead', () => {
    expect(waitEstimate({ baseMinutes: 7, ahead: 0, served: 9 })).toEqual({
      etaMinutes: 7,
      busy: false,
    });
  });

  it('inflates the promise with the queue at the kitchen’s CURRENT pace', () => {
    // 3 ready in 30 min = one order every 10 min; 6 ahead = an hour of queue.
    expect(waitEstimate({ baseMinutes: 7, ahead: 6, served: 3 })).toEqual({
      etaMinutes: 67,
      busy: true,
    });
  });

  it('shortens the same queue when the kitchen is faster today', () => {
    const slow = waitEstimate({ baseMinutes: 7, ahead: 6, served: 3 });
    const fast = waitEstimate({ baseMinutes: 7, ahead: 6, served: 30 });
    expect(slow?.etaMinutes).toBeGreaterThan(fast?.etaMinutes ?? 0);
    // 30 ready in 30 min = one a minute, so six ahead costs six minutes.
    expect(fast?.etaMinutes).toBe(13);
  });

  it('falls back to a per-order pace when nothing has been served in the window', () => {
    expect(waitEstimate({ baseMinutes: 7, ahead: 2, served: 0 })?.etaMinutes).toBe(
      7 + 2 * FALLBACK_MINUTES_PER_ORDER
    );
  });

  it('caps the estimate instead of promising an hour of nothing', () => {
    const estimate = waitEstimate({ baseMinutes: 30, ahead: 500, served: 1 });
    expect(estimate?.etaMinutes).toBe(MAX_ETA_MINUTES);
  });

  it('uses the busy threshold, not a feeling', () => {
    expect(waitEstimate({ baseMinutes: BUSY_ETA_MINUTES - 1, ahead: 0, served: 30 })?.busy).toBe(
      false
    );
    expect(waitEstimate({ baseMinutes: BUSY_ETA_MINUTES, ahead: 0, served: 30 })?.busy).toBe(true);
    // A deep queue marks the shop busy even while the pace still looks quick.
    expect(waitEstimate({ baseMinutes: 2, ahead: 5, served: 60 })?.busy).toBe(true);
  });

  it('answers nothing when there is no history and no one ahead', () => {
    expect(waitEstimate({ baseMinutes: null, ahead: 0, served: 0 })).toBeNull();
  });

  it('still answers when there is no history but a queue exists', () => {
    const out = waitEstimate({ baseMinutes: null, ahead: 3, served: 15 });
    expect(out).not.toBeNull();
    expect(out?.etaMinutes).toBeGreaterThan(0);
  });

  it('never returns a zero or a negative wait', () => {
    expect(waitEstimate({ baseMinutes: 0.1, ahead: 0, served: 0 })?.etaMinutes).toBe(1);
    expect(waitEstimate({ baseMinutes: 5, ahead: -4, served: -9 })?.etaMinutes).toBe(5);
  });
});

describe('remainingMinutes', () => {
  it('counts down, and stops at one minute instead of going negative', () => {
    expect(remainingMinutes(12, 2.2)).toBe(10);
    expect(remainingMinutes(12, 30)).toBe(1);
    expect(remainingMinutes(12, Number.NaN)).toBe(12);
  });
});

describe('aheadLine', () => {
  it('says «دورك الحين» when nobody is in the kitchen before this order', () => {
    expect(aheadLine(0)).toBe('دورك الحين');
  });

  it('uses the Arabic count forms 1 / 2 / 3–10 / 11+', () => {
    expect(aheadLine(1)).toBe('قبلك طلب واحد');
    expect(aheadLine(2)).toBe('قبلك طلبان');
    expect(aheadLine(3)).toBe('قبلك 3 طلبات');
    expect(aheadLine(10)).toBe('قبلك 10 طلبات');
    expect(aheadLine(11)).toBe('قبلك 11 طلباً');
    expect(aheadLine(23)).toBe('قبلك 23 طلباً');
  });

  it('refuses an impossible count instead of printing it', () => {
    expect(aheadLine(-1)).toBeNull();
    expect(aheadLine(Number.NaN)).toBeNull();
  });
});
