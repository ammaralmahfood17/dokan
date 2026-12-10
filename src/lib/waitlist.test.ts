import { describe, expect, it } from 'vitest';
import { isValidPartySize, positionLabel, waitLink } from '@/lib/waitlist';

/**
 * Phase 8 (Wave 2, 2026-12-10) — the queue's client-side rules. The RPC refuses
 * the same values; these assertions keep the screen from offering what the
 * database will reject, and keep the customer's sentence honest.
 */
describe('isValidPartySize', () => {
  it('accepts 1..30 whole numbers', () => {
    expect(isValidPartySize('1')).toBe(true);
    expect(isValidPartySize('30')).toBe(true);
  });

  it('refuses 0, 31, decimals and text', () => {
    expect(isValidPartySize('0')).toBe(false);
    expect(isValidPartySize('31')).toBe(false);
    expect(isValidPartySize('2.5')).toBe(false);
    expect(isValidPartySize('عائلة')).toBe(false);
  });
});

describe('positionLabel', () => {
  it('says «أنت التالي» when nobody is ahead', () => {
    expect(positionLabel(0)).toBe('أنت التالي');
  });

  it('uses the dual for one and two, and the plural above that', () => {
    expect(positionLabel(1)).toBe('أمامك شخص واحد');
    expect(positionLabel(2)).toBe('أمامك شخصان');
    expect(positionLabel(5)).toBe('أمامك 5 أشخاص');
  });

  it('renders nothing when there is no position (called / seated)', () => {
    expect(positionLabel(null)).toBe('');
  });
});

describe('waitLink', () => {
  it('builds the store-scoped page, and the token variant once joined', () => {
    expect(waitLink('estikana')).toBe('/estikana/wait');
    expect(waitLink('estikana', 'abc123')).toBe('/estikana/wait?t=abc123');
  });
});
