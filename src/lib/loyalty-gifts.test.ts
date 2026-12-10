import { describe, expect, it } from 'vitest';
import {
  GIFT_MAX_STAMPS,
  giftState,
  isValidGiftCode,
  parseGiftStamps,
} from '@/lib/loyalty';

/**
 * Phase 7 (Wave 1, 2026-12-10) — the gift rules the RPC also enforces. If the
 * screen lets a value through that the database refuses, the cashier reads an
 * error at the counter, so both sides are pinned here.
 */
describe('isValidGiftCode', () => {
  it('accepts exactly six digits', () => {
    expect(isValidGiftCode('123456')).toBe(true);
    expect(isValidGiftCode(' 654321 ')).toBe(true);
  });

  it('refuses shorter, longer, and non-numeric codes', () => {
    expect(isValidGiftCode('12345')).toBe(false);
    expect(isValidGiftCode('1234567')).toBe(false);
    expect(isValidGiftCode('12a456')).toBe(false);
    expect(isValidGiftCode('')).toBe(false);
  });
});

describe('parseGiftStamps', () => {
  it('accepts 1..10 whole numbers', () => {
    expect(parseGiftStamps('1')).toBe(1);
    expect(parseGiftStamps('10')).toBe(GIFT_MAX_STAMPS);
  });

  it('refuses 0, 11, decimals and text', () => {
    expect(parseGiftStamps('0')).toBeNull();
    expect(parseGiftStamps('11')).toBeNull();
    expect(parseGiftStamps('2.5')).toBeNull();
    expect(parseGiftStamps('كثير')).toBeNull();
  });
});

describe('giftState', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');

  it('is open while unclaimed and inside the window', () => {
    expect(giftState({ claimed_at: null, expires_at: '2026-12-20T12:00:00Z' }, now)).toBe('open');
  });

  it('is claimed as soon as a customer takes it', () => {
    expect(giftState({ claimed_at: '2026-12-11T09:00:00Z', expires_at: '2026-12-20T12:00:00Z' }, now)).toBe('claimed');
  });

  it('is expired after the window even if nobody took it', () => {
    expect(giftState({ claimed_at: null, expires_at: '2026-12-01T12:00:00Z' }, now)).toBe('expired');
  });
});
