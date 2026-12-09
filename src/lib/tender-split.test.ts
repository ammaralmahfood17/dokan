import { describe, it, expect } from 'vitest';
import { checkTenders } from './tender-split';

const noRounding = null;
const fiveFils = { precision: 0.05 as const, mode: 'half_up' as const, onlyCash: false };

describe('checkTenders', () => {
  it('accepts a single exact tender', () => {
    const r = checkTenders(1.2, [{ method: 'cash', amount: 1.2 }], noRounding);
    expect(r).toMatchObject({ ok: true, paid: 1.2, change: 0, delta: 0 });
  });

  it('accepts a cash + benefitpay split — the normal case', () => {
    const r = checkTenders(
      1.5,
      [
        { method: 'cash', amount: 0.3 },
        { method: 'benefitpay', amount: 1.2 },
      ],
      noRounding
    );
    expect(r).toMatchObject({ ok: true, paid: 1.5, change: 0, methods: ['cash', 'benefitpay'] });
  });

  it('refuses an empty set and non-positive amounts', () => {
    expect(checkTenders(1, [], noRounding)).toEqual({ ok: false, code: 'EMPTY' });
    expect(checkTenders(1, [{ method: 'cash', amount: 0 }], noRounding)).toEqual({
      ok: false,
      code: 'BAD_AMOUNT',
    });
    expect(checkTenders(1, [{ method: 'cash', amount: Number.NaN }], noRounding)).toEqual({
      ok: false,
      code: 'BAD_AMOUNT',
    });
  });

  it('reports the shortfall against the ROUNDED total, not the raw one', () => {
    // 0.333 rounds to 0.335 at half a fil; paying the raw total is short by 0.002.
    const r = checkTenders(
      0.333,
      [{ method: 'cash', amount: 0.333 }],
      { precision: 0.005, mode: 'half_up', onlyCash: false }
    );
    expect(r).toEqual({ ok: false, code: 'SHORT', shortfall: 0.002 });
  });

  it('allows change only out of cash', () => {
    const cash = checkTenders(1.0, [{ method: 'cash', amount: 1.2 }], noRounding);
    expect(cash).toMatchObject({ ok: true, change: 0.2 });

    expect(checkTenders(1.0, [{ method: 'benefitpay', amount: 1.2 }], noRounding)).toEqual({
      ok: false,
      code: 'OVERPAY_WITHOUT_CASH',
    });
  });

  it('refuses change larger than the cash actually handed over', () => {
    // 0.2 cash + 1.0 card for a 0.5 bill: the 0.7 overpayment is not payable in
    // change from 0.2 of cash.
    const r = checkTenders(
      0.5,
      [
        { method: 'cash', amount: 0.2 },
        { method: 'benefitpay', amount: 1.0 },
      ],
      noRounding
    );
    expect(r).toEqual({ ok: false, code: 'CHANGE_EXCEEDS_CASH' });
  });

  it('carries the rounding delta into the check', () => {
    const r = checkTenders(0.32, [{ method: 'cash', amount: 0.3 }], fiveFils);
    expect(r).toMatchObject({ ok: true, roundedTotal: 0.3, delta: -0.02, change: 0 });
  });
});
