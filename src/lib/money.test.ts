import { describe, expect, it } from 'vitest';
import { formatMoney, moneyParts } from './money';

describe('moneyParts()', () => {
  it('splits value and currency exactly once', () => {
    expect(moneyParts(0, 'BHD')).toEqual({ value: '0.000', currency: 'BHD' });
    expect(moneyParts(1.5, 'BHD')).toEqual({ value: '1.500', currency: 'BHD' });
    expect(moneyParts(1234.567, 'BHD')).toEqual({ value: '1,234.567', currency: 'BHD' });
  });

  it('keeps the minus sign on refunds', () => {
    expect(moneyParts(-2.25, 'BHD').value).toBe('-2.250');
  });

  it('uses the currency own decimals (non-3-decimal)', () => {
    expect(moneyParts(1.5, 'SAR')).toEqual({ value: '1.50', currency: 'SAR' });
    expect(moneyParts(1.5, 'JPY').value).toBe('2');
  });

  it('renders zero for non-finite input instead of NaN', () => {
    expect(moneyParts(Number.NaN, 'BHD').value).toBe('0.000');
  });
});

describe('formatMoney()', () => {
  it('never repeats the currency code', () => {
    expect(formatMoney(1.5, 'BHD').match(/BHD/g)).toHaveLength(1);
  });

  it('matches the parts contract', () => {
    expect(formatMoney(1.5, 'BHD')).toContain('1.500 BHD');
  });
});
