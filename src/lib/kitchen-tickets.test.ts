import { describe, expect, it } from 'vitest';
import { needsPaymentConfirm } from './kitchen-tickets';

/**
 * PROD-04: «أرسلت التحويل» records only a claim. The kitchen's «تم التسليم» must ask
 * «تأكيد وصول المبلغ» exactly while that claim is unpaid — the dialog shipped dead
 * once (state never set, deliveries went straight through), so the condition lives
 * here with a test instead of inline in the handler.
 */
describe('needsPaymentConfirm', () => {
  it('asks when the guest claimed a transfer and the money is not recorded', () => {
    expect(needsPaymentConfirm({ payment_claimed_at: '2026-12-31T10:00:00Z', paid_at: null })).toBe(true);
  });

  it('does not ask once the money is recorded', () => {
    expect(
      needsPaymentConfirm({ payment_claimed_at: '2026-12-31T10:00:00Z', paid_at: '2026-12-31T10:05:00Z' })
    ).toBe(false);
  });

  it('does not ask on an order with no claim', () => {
    expect(needsPaymentConfirm({ payment_claimed_at: null, paid_at: null })).toBe(false);
    expect(needsPaymentConfirm({})).toBe(false);
  });
});
