import { describe, expect, it } from 'vitest';
import { LOYALTY_TARGET, isValidPhone, normalisePhone, rewardProgress } from './loyalty';

describe('normalisePhone', () => {
  it('keeps digits only', () => {
    expect(normalisePhone('+973 3555 1234')).toBe('35551234');
    expect(normalisePhone('(3555)-1234')).toBe('35551234');
  });

  it('lands the international and the national form on ONE card', () => {
    const local = normalisePhone('35551234');
    expect(normalisePhone('+973 3555 1234')).toBe(local);
    expect(normalisePhone('00973 3555 1234')).toBe(local);
    expect(normalisePhone('97335551234')).toBe(local);
  });

  it('leaves a full number alone when it is not a GCC prefix', () => {
    expect(normalisePhone('447700900123')).toBe('447700900123');
  });
});

describe('isValidPhone', () => {
  it('accepts a local 8-digit number and a full E.164', () => {
    expect(isValidPhone('35551234')).toBe(true);
    expect(isValidPhone('+973 3555 1234')).toBe(true);
  });

  it('refuses too short and too long', () => {
    expect(isValidPhone('1234567')).toBe(false);
    expect(isValidPhone('1234567890123456')).toBe(false);
    expect(isValidPhone('')).toBe(false);
  });
});

describe('rewardProgress', () => {
  it('fills boxes up to the target and reports what is left', () => {
    expect(rewardProgress(0)).toEqual({ filled: 0, remaining: 10, ready: false });
    expect(rewardProgress(4)).toEqual({ filled: 4, remaining: 6, ready: false });
    expect(rewardProgress(9)).toEqual({ filled: 9, remaining: 1, ready: false });
  });

  it('is ready at the target and stays capped past it', () => {
    expect(rewardProgress(10)).toEqual({ filled: 10, remaining: 0, ready: true });
    expect(rewardProgress(13)).toEqual({ filled: LOYALTY_TARGET, remaining: 0, ready: true });
  });

  it('never reports a negative or fractional balance as a filled box', () => {
    expect(rewardProgress(-2)).toEqual({ filled: 0, remaining: 10, ready: false });
    expect(rewardProgress(3.7)).toEqual({ filled: 3, remaining: 7, ready: false });
    expect(rewardProgress(Number.NaN)).toEqual({ filled: 0, remaining: 10, ready: false });
  });
});
