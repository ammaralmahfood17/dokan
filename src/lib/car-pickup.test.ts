import { describe, expect, it } from 'vitest';
import {
  carSummary,
  normaliseCarDescription,
  normalisePaymentPreference,
  normalisePhone,
  normalisePlate,
} from './car-pickup';

describe('normalisePhone', () => {
  it('keeps digits, drops spaces and a +', () => {
    expect(normalisePhone('+973 3689 7959')).toBe('97336897959');
    expect(normalisePhone('36897959')).toBe('36897959');
  });
  it('rejects junk and absurd lengths', () => {
    expect(normalisePhone('')).toBeNull();
    expect(normalisePhone('abc')).toBeNull();
    expect(normalisePhone('12345')).toBeNull();
    expect(normalisePhone('123456789012345678901')).toBeNull();
    expect(normalisePhone(null)).toBeNull();
    expect(normalisePhone(12345)).toBeNull();
  });
});

describe('normalisePlate', () => {
  it('trims, collapses spaces, upper-cases, caps at 16', () => {
    expect(normalisePlate('  3869  68 ')).toBe('3869 68');
    expect(normalisePlate('abc 123')).toBe('ABC 123');
    expect(normalisePlate('x'.repeat(40))).toHaveLength(16);
  });
  it('blank ⇒ null', () => {
    expect(normalisePlate('   ')).toBeNull();
    expect(normalisePlate(undefined)).toBeNull();
  });
});

describe('normaliseCarDescription', () => {
  it('collapses whitespace and caps at 80', () => {
    expect(normaliseCarDescription('  كامري   بيضا  ')).toBe('كامري بيضا');
    expect(normaliseCarDescription('y'.repeat(200))).toHaveLength(80);
    expect(normaliseCarDescription('')).toBeNull();
  });
});

describe('normalisePaymentPreference', () => {
  it('accepts cash / benefitpay only', () => {
    expect(normalisePaymentPreference('cash')).toBe('cash');
    expect(normalisePaymentPreference(' BenefitPay ')).toBe('benefitpay');
    expect(normalisePaymentPreference('card')).toBeNull();
    expect(normalisePaymentPreference(null)).toBeNull();
  });
});

describe('carSummary', () => {
  it('joins what exists', () => {
    expect(carSummary('3869 68', 'كامري بيضا')).toBe('كامري بيضا · 3869 68');
    expect(carSummary('3869 68', null)).toBe('3869 68');
    expect(carSummary(null, null)).toBeNull();
  });
});
