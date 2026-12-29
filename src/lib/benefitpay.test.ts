import { describe, expect, it } from 'vitest';
import {
  buildBenefitPayPayload,
  formatIban,
  isValidIban,
  normaliseIban,
  payloadAmount,
} from './benefitpay';

/**
 * The two valid IBANs are real, checksum-correct examples: one from the ISO
 * 13616 registry (BH67BMAG…) and the merchant's own (BH32AUBB…, the one the
 * live QR carried on 2026-12-06). Mutating a single digit must fail — that is
 * the whole reason the checksum exists.
 */
const VALID_1 = 'BH67BMAG00001299123456';
const VALID_2 = 'BH32AUBB00020470732300';

describe('formatIban()', () => {
  it('groups the account in fours for the screen, and copies the unspaced one', () => {
    expect(formatIban('BH85 AAAA 1234 5678 9012 34')).toBe('BH85 AAAA 1234 5678 9012 34');
    expect(formatIban('bh85aaaa12345678901234')).toBe('BH85 AAAA 1234 5678 9012 34');
    expect(formatIban('BH85AAAA12345678901234').replace(/\s/g, '')).toHaveLength(22);
  });
});

describe('normaliseIban()', () => {
  it('accepts what a paste from a bank app looks like', () => {
    expect(normaliseIban(' bh67 bmag 0000 1299 1234 56 ')).toBe(VALID_1);
  });
});

describe('isValidIban()', () => {
  it('accepts checksum-correct Bahraini IBANs', () => {
    expect(isValidIban(VALID_1)).toBe(true);
    expect(isValidIban(VALID_2)).toBe(true);
    expect(isValidIban(normaliseIban(VALID_2))).toBe(true);
  });

  it('rejects a single mistyped digit — the case that sends money to a stranger', () => {
    expect(isValidIban('BH67BMAG00001299123457')).toBe(false);
    expect(isValidIban('BH32AUBB00020470732301')).toBe(false);
  });

  it('rejects the right shape with a broken checksum', () => {
    expect(isValidIban('BH00AUBB00020470732300')).toBe(false);
  });

  it('rejects other countries, short strings and junk', () => {
    expect(isValidIban('AE070331234567890123456')).toBe(false);
    expect(isValidIban('BH32AUBB0002047073230')).toBe(false);
    expect(isValidIban('')).toBe(false);
  });
});

describe('payloadAmount()', () => {
  it('always renders three decimals as a string', () => {
    expect(payloadAmount(3.2)).toBe('3.200');
    expect(payloadAmount(0.1)).toBe('0.100');
    expect(payloadAmount(12)).toBe('12.000');
  });

  it('rounds float noise instead of printing it', () => {
    expect(payloadAmount(0.1 + 0.2)).toBe('0.300');
    expect(payloadAmount(3.0004)).toBe('3.000');
  });

  it('never emits a negative amount', () => {
    expect(payloadAmount(-1)).toBe('0.000');
    expect(payloadAmount(Number.NaN)).toBe('0.000');
  });

  it('refuses a non-BHD currency: the payload is Bahrain-only', () => {
    expect(() => payloadAmount(3, 'SAR')).toThrow('BENEFITPAY_IS_BHD_ONLY');
  });
});

describe('buildBenefitPayPayload()', () => {
  it('encodes exactly what the live BenefitPay QR carried', () => {
    expect(buildBenefitPayPayload(VALID_2, 0.1)).toBe(
      '{"iban":"BH32AUBB00020470732300","amount":"0.100"}'
    );
  });

  it('normalises the IBAN before encoding', () => {
    expect(buildBenefitPayPayload(' bh32aubb 00020470732300 ', 3.2)).toContain(
      '"iban":"BH32AUBB00020470732300"'
    );
  });

  it('refuses to build a QR nobody can pay', () => {
    expect(() => buildBenefitPayPayload('BH00AUBB00020470732300', 1)).toThrow('INVALID_IBAN');
    expect(() => buildBenefitPayPayload('', 1)).toThrow('INVALID_IBAN');
  });
});
