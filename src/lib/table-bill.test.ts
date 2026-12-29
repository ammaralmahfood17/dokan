import { describe, expect, it } from 'vitest';
import { summarizeBill } from './table-bill';

describe('summarizeBill', () => {
  it('adds the orders up and keeps the paid part out of «المتبقي»', () => {
    const bill = summarizeBill([
      { total_amount: '1.500', paid_at: '2026-12-29T10:00:00Z', status: 'delivered' },
      { total_amount: 2, paid_at: null, status: 'preparing' },
    ]);
    expect(bill.total).toBe(3.5);
    expect(bill.unpaid).toBe(2);
    expect(bill.orderCount).toBe(2);
  });

  it('leaves cancelled orders off the bill entirely', () => {
    const bill = summarizeBill([
      { total_amount: 5, status: 'cancelled', order_items: [{ product_name: 'شاي', quantity: 2, unit_price: 2.5 }] },
      { total_amount: 1, status: 'delivered' },
    ]);
    expect(bill.total).toBe(1);
    expect(bill.orderCount).toBe(1);
    expect(bill.lines).toHaveLength(0);
  });

  it('merges the same product at the same price but keeps different prices apart', () => {
    const bill = summarizeBill([
      {
        total_amount: 6,
        order_items: [
          { product_name: 'كرك', quantity: 2, unit_price: 1.5 },
          { product_name: 'كرك', quantity: 1, unit_price: 2 },
        ],
      },
      { total_amount: 1.5, order_items: [{ product_name: 'كرك', quantity: 1, unit_price: 1.5 }] },
    ]);
    expect(bill.lines).toEqual([
      { name: 'كرك', quantity: 3, unitPrice: 1.5, total: 4.5 },
      { name: 'كرك', quantity: 1, unitPrice: 2, total: 2 },
    ]);
  });

  it('prices a line with its addons, the way the order total was charged', () => {
    const bill = summarizeBill([
      {
        total_amount: 4.5,
        order_items: [
          {
            product_name: 'قهوة',
            quantity: 1,
            unit_price: 3.5,
            addons: [{ name: 'حليب لوز', price: '1.000' }],
          },
        ],
      },
    ]);
    expect(bill.lines[0]).toEqual({ name: 'قهوة', quantity: 1, unitPrice: 4.5, total: 4.5 });
  });

  it('is safe on the garbage a restored/older payload can carry', () => {
    expect(summarizeBill(null)).toEqual({ lines: [], total: 0, unpaid: 0, orderCount: 0 });
    expect(
      summarizeBill([
        { total_amount: 'x', status: 'delivered', order_items: [{ quantity: 0 }, { quantity: '2', unit_price: null }] },
      ]).total
    ).toBe(0);
    const bill = summarizeBill([{ status: 'delivered', order_items: [{ quantity: 2, unit_price: 1, product_name: '' }] }]);
    expect(bill.lines[0].name).toBe('صنف');
    expect(bill.lines[0].total).toBe(2);
  });

  it('stays on the 3-decimal money grid', () => {
    const bill = summarizeBill([
      { total_amount: 0.1, order_items: [{ product_name: 'x', quantity: 3, unit_price: 0.333 }] },
      { total_amount: 0.2 },
    ]);
    expect(bill.total).toBe(0.3);
    expect(bill.lines[0].total).toBe(0.999);
  });
});
