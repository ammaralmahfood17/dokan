import { describe, expect, it } from 'vitest';
import {
  dailyPortionValue,
  dailyPortionsErrorMessage,
  validateDailyPortions,
} from './daily-portions';

describe('validateDailyPortions', () => {
  it('skips blank rows and keeps the entered numbers', () => {
    const r = validateDailyPortions([
      { product_id: 'a', quantity: '5' },
      { product_id: 'b', quantity: '  ' },
      { product_id: 'c', quantity: '0' },
    ]);
    expect(r).toEqual({
      ok: true,
      items: [
        { product_id: 'a', quantity: 5 },
        { product_id: 'c', quantity: 0 },
      ],
    });
  });

  it('refuses a sheet with nothing entered', () => {
    expect(validateDailyPortions([{ product_id: 'a', quantity: '' }])).toEqual({
      ok: false,
      message: 'أدخل كمية صنف واحد على الأقل',
    });
  });

  it('refuses a non-integer or out-of-range number', () => {
    expect(validateDailyPortions([{ product_id: 'a', quantity: '-1' }]).ok).toBe(false);
    expect(validateDailyPortions([{ product_id: 'a', quantity: '1.5' }]).ok).toBe(false);
    expect(validateDailyPortions([{ product_id: 'a', quantity: '10000' }]).ok).toBe(false);
    expect(validateDailyPortions([{ product_id: 'a', quantity: 'abc' }]).ok).toBe(false);
  });
});

describe('dailyPortionValue', () => {
  const today = '2026-12-20';

  it('prefills only a product counted today', () => {
    expect(
      dailyPortionValue({ daily_stock: true, stock: 4, stock_day: today }, today)
    ).toBe('4');
    expect(
      dailyPortionValue({ daily_stock: true, stock: 4, stock_day: '2026-12-19' }, today)
    ).toBe('');
    expect(dailyPortionValue({ daily_stock: true, stock: null, stock_day: today }, today)).toBe('');
    expect(dailyPortionValue({ daily_stock: false, stock: 4, stock_day: today }, today)).toBe('');
  });
});

describe('dailyPortionsErrorMessage', () => {
  it('names the real causes instead of a generic failure', () => {
    expect(dailyPortionsErrorMessage({ message: 'PRODUCT_NOT_FOUND' })).toContain('كمية يومية');
    expect(dailyPortionsErrorMessage({ message: 'not authorized' })).toContain('صلاحية');
    expect(dailyPortionsErrorMessage({ code: '42501' })).toContain('صلاحية');
    expect(dailyPortionsErrorMessage({ message: 'boom' })).toBe('فشل حفظ كميات اليوم');
  });
});
