import { describe, it, expect } from 'vitest';
import {
  classifyPayment,
  fromFils,
  paidTolerance,
  roundTotal,
  stepFils,
  toFils,
} from './cash-rounding';

const halfFils = { precision: 0.005 as const, mode: 'half_up' as const, onlyCash: false };
const fiveFils = { precision: 0.05 as const, mode: 'half_up' as const, onlyCash: false };
const fiveFilsUp = { precision: 0.05 as const, mode: 'up' as const, onlyCash: false };

describe('fils conversion', () => {
  it('keeps three decimals through the float boundary', () => {
    // 1.005 * 1000 is 1004.9999999999999 without the toFixed step.
    expect(toFils(1.005)).toBe(1005);
    expect(toFils(0.1 + 0.2)).toBe(300);
    expect(fromFils(1005)).toBe(1.005);
  });

  it('maps every accepted step to whole fils', () => {
    expect([0.005, 0.01, 0.05, 0.1].map((p) => stepFils(p as 0.005))).toEqual([5, 10, 50, 100]);
  });
});

describe('roundTotal', () => {
  it('is the identity when the project has no profile', () => {
    expect(roundTotal(0.333, null)).toEqual({ roundedTotal: 0.333, delta: 0 });
  });

  it('is the identity when the total already sits on the step', () => {
    expect(roundTotal(0.3, fiveFils)).toEqual({ roundedTotal: 0.3, delta: 0 });
  });

  it('rounds half up, ties away from zero', () => {
    expect(roundTotal(0.32, fiveFils)).toEqual({ roundedTotal: 0.3, delta: -0.02 });
    expect(roundTotal(0.325, fiveFils)).toEqual({ roundedTotal: 0.35, delta: 0.025 });
    expect(roundTotal(0.333, halfFils)).toEqual({ roundedTotal: 0.335, delta: 0.002 });
  });

  it('rounds up: always away from zero, even below the half step', () => {
    expect(roundTotal(0.301, fiveFilsUp)).toEqual({ roundedTotal: 0.35, delta: 0.049 });
    expect(roundTotal(0.3, fiveFilsUp)).toEqual({ roundedTotal: 0.3, delta: 0 });
  });

  it('mirrors the sign on a refund', () => {
    expect(roundTotal(-0.325, fiveFils)).toEqual({ roundedTotal: -0.35, delta: -0.025 });
  });

  it('rounds only the cash share when onlyCash is set', () => {
    const onlyCash = { precision: 0.05 as const, mode: 'half_up' as const, onlyCash: true };
    // Card part stays exact; 1.033 of cash moves to 1.05.
    expect(roundTotal(2.533, onlyCash, { method: 'cash', cashShare: 1.033 })).toEqual({
      roundedTotal: 2.55,
      delta: 0.017,
    });
    // A card sale is never rounded, whatever the profile says.
    expect(roundTotal(2.533, onlyCash, { method: 'benefitpay' })).toEqual({
      roundedTotal: 2.533,
      delta: 0,
    });
  });
});

describe('paid test', () => {
  it('uses half a step under half_up and a full step under up', () => {
    expect(paidTolerance(halfFils)).toBe(0.002);
    expect(paidTolerance(fiveFils)).toBe(0.025);
    expect(paidTolerance(fiveFilsUp)).toBe(0.05);
    expect(paidTolerance(null)).toBe(0);
  });

  it('calls the rounded amount exact, not over', () => {
    expect(classifyPayment(0.333, 0.335, halfFils)).toBe('exact');
    expect(classifyPayment(0.333, 0.333, halfFils)).toBe('accepted'); // 0.002 short of 0.335, inside tolerance
  });

  it('accepts a drift inside the tolerance and refuses one beyond it', () => {
    // 0.32 rounds to a 0.30 bill; tolerance is 0.025.
    expect(classifyPayment(0.32, 0.31, fiveFils)).toBe('accepted');
    expect(classifyPayment(0.32, 0.27, fiveFils)).toBe('short');
    expect(classifyPayment(0.32, 0.34, fiveFils)).toBe('over');
  });

  it('flags an overpayment beyond tolerance', () => {
    expect(classifyPayment(1, 1.5, fiveFils)).toBe('over');
  });
});
