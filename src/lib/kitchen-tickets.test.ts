import { describe, expect, it } from 'vitest';
import { needsPaymentConfirm } from './kitchen-tickets';

/**
 * PROD-04: «أرسلت التحويل» records only a claim. The kitchen's «تم التسليم» asks
 * «تأكيد وصول المبلغ» for counter/takeaway (سفري) and car (سيارة) orders only —
 * a table (طاولة) order is settled at the table and never asks here.
 */
describe('needsPaymentConfirm', () => {
  it('asks on a takeaway (سفري) order with an unpaid claim', () => {
    expect(
      needsPaymentConfirm({ type: 'walkin', payment_claimed_at: '2026-12-31T10:00:00Z', paid_at: null })
    ).toBe(true);
  });

  it('asks on a car (سيارة) order with an unpaid claim', () => {
    expect(
      needsPaymentConfirm({ type: 'drivethru', payment_claimed_at: '2026-12-31T10:00:00Z', paid_at: null })
    ).toBe(true);
  });

  it('never asks on a table (طاولة) order, even with an unpaid claim', () => {
    expect(
      needsPaymentConfirm({ type: 'dinein', payment_claimed_at: '2026-12-31T10:00:00Z', paid_at: null })
    ).toBe(false);
  });

  it('does not ask once the money is recorded', () => {
    expect(
      needsPaymentConfirm({
        type: 'walkin',
        payment_claimed_at: '2026-12-31T10:00:00Z',
        paid_at: '2026-12-31T10:05:00Z',
      })
    ).toBe(false);
  });

  it('does not ask on an order with no claim', () => {
    expect(needsPaymentConfirm({ type: 'walkin', payment_claimed_at: null, paid_at: null })).toBe(false);
    expect(needsPaymentConfirm({})).toBe(false);
  });
});
