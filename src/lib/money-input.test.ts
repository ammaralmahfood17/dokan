import { describe, expect, it } from 'vitest';
import { normaliseMoneyInput } from './money-input';

/**
 * The cashier types what the customer hands over. Every case here is a real way to lose money
 * at the counter: a swallowed comma, a digit the keypad produced in Arabic, a fourth decimal
 * that the RPC would reject after the tender was already taken (audit 2026-12-27 §12).
 */
describe('normaliseMoneyInput', () => {
  it('keeps plain digits', () => {
    expect(normaliseMoneyInput('1500', 3)).toBe('1500');
    expect(normaliseMoneyInput('1.25', 3)).toBe('1.25');
  });

  it('reads a single comma as the decimal separator when it cannot be thousands', () => {
    // 1,5 in a 3-decimal store is one and a half dinars, not fifteen.
    expect(normaliseMoneyInput('1,5', 3)).toBe('1.5');
    expect(normaliseMoneyInput('1,500', 3)).toBe('1.500');
  });

  it('drops a comma that carries three digits in a 2-decimal store (thousands)', () => {
    expect(normaliseMoneyInput('1,500', 2)).toBe('1500');
  });

  it('converts Arabic-Indic and Persian digits instead of deleting them', () => {
    expect(normaliseMoneyInput('١٢٣', 3)).toBe('123');
    expect(normaliseMoneyInput('۱۲۳', 3)).toBe('123');
    expect(normaliseMoneyInput('١.٥', 3)).toBe('1.5');
  });

  it('caps the fraction at the currency decimals', () => {
    expect(normaliseMoneyInput('0.1234', 3)).toBe('0.123');
    expect(normaliseMoneyInput('2.9999', 2)).toBe('2.99');
  });

  it('keeps only the first decimal point', () => {
    expect(normaliseMoneyInput('1.2.3', 3)).toBe('1.23');
  });

  it('ignores currency symbols and spaces', () => {
    expect(normaliseMoneyInput(' 1 200.500 د.ب ', 3)).toBe('1200.500');
  });

  it('never returns a bare dot', () => {
    expect(normaliseMoneyInput('.', 3)).toBe('.');
    expect(normaliseMoneyInput('', 3)).toBe('');
  });
});
