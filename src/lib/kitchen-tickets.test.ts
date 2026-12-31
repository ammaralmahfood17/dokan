import { describe, expect, it } from 'vitest';
import { asksPaymentOnDeliver } from './kitchen-tickets';

/**
 * «تم التسليم» in the kitchen hands over سفري (walkin) and سيارة (drivethru) orders
 * at the counter, so it asks the staff for the amount received (كاش / بنفت باي).
 * A table (dinein) order is settled at the table and never asks; an order already
 * marked paid is not asked twice.
 */
describe('asksPaymentOnDeliver', () => {
  it('asks on a takeaway (سفري) order that is not paid', () => {
    expect(asksPaymentOnDeliver({ type: 'walkin', paid_at: null })).toBe(true);
  });

  it('asks on a car (سيارة) order that is not paid', () => {
    expect(asksPaymentOnDeliver({ type: 'drivethru', paid_at: null })).toBe(true);
  });

  it('never asks on a table (طاولة) order', () => {
    expect(asksPaymentOnDeliver({ type: 'dinein', paid_at: null })).toBe(false);
  });

  it('does not ask on an order already marked paid', () => {
    expect(asksPaymentOnDeliver({ type: 'walkin', paid_at: '2026-12-31T10:05:00Z' })).toBe(false);
    expect(asksPaymentOnDeliver({ type: 'drivethru', paid_at: '2026-12-31T10:05:00Z' })).toBe(false);
  });
});
