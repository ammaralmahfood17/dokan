import { describe, expect, it } from 'vitest';
import { groupUnpaidDebts, splitGuestBills, type SplitOrder, type UnpaidOrder } from './unpaid-debts';

function order(over: Partial<UnpaidOrder> = {}): UnpaidOrder {
  return {
    id: 'o1',
    order_number: 1,
    guest_id: 'g1',
    guest_label: 'أحمد',
    total_amount: 1.5,
    created_at: '2026-12-01T10:00:00Z',
    table_id: 't1',
    type: 'dinein',
    tables: { number: 1 },
    ...over,
  };
}

describe('groupUnpaidDebts', () => {
  it('sums one guest into one debt across tables and dates', () => {
    const groups = groupUnpaidDebts(
      [
        order({ id: 'a', total_amount: 1.5, created_at: '2026-12-01T10:00:00Z' }),
        order({
          id: 'b',
          total_amount: 2.25,
          created_at: '2026-12-03T11:00:00Z',
          table_id: 't2',
          tables: { number: 2 },
        }),
      ],
      'BHD'
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].total).toBe(3.75);
    expect(groups[0].orders).toHaveLength(2);
    expect(groups[0].tables).toEqual([1, 2]);
    expect(groups[0].oldestAt).toBe('2026-12-01T10:00:00Z');
  });

  it('never merges two different guests who share a name', () => {
    const groups = groupUnpaidDebts(
      [order({ id: 'a', guest_id: 'g1' }), order({ id: 'b', guest_id: 'g2' })],
      'BHD'
    );
    expect(groups).toHaveLength(2);
  });

  it('keeps an anonymous order on its own, labelled by its number', () => {
    const groups = groupUnpaidDebts(
      [order({ guest_id: null, guest_label: null, order_number: 42 })],
      'BHD'
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe('طلب #42');
  });

  it('drops zero and negative balances (comps, corrections)', () => {
    const groups = groupUnpaidDebts(
      [order({ id: 'a', total_amount: 0 }), order({ id: 'b', total_amount: -1 })],
      'BHD'
    );
    expect(groups).toEqual([]);
  });

  it('orders the list by the oldest debt first', () => {
    const groups = groupUnpaidDebts(
      [
        order({ id: 'new', guest_id: 'g2', guest_label: 'جديد', created_at: '2026-12-05T10:00:00Z' }),
        order({ id: 'old', guest_id: 'g1', guest_label: 'قديم', created_at: '2026-12-01T10:00:00Z' }),
      ],
      'BHD'
    );
    expect(groups.map((g) => g.label)).toEqual(['قديم', 'جديد']);
  });

  it('rounds the total to the currency decimals', () => {
    const groups = groupUnpaidDebts(
      [order({ id: 'a', total_amount: 0.1 }), order({ id: 'b', total_amount: 0.2 })],
      'BHD'
    );
    expect(groups[0].total).toBe(0.3);
  });
});


describe('splitGuestBills', () => {
  function line(over: Partial<SplitOrder> = {}): SplitOrder {
    return {
      id: 'o1',
      guest_id: 'g1',
      guest_label: 'أحمد',
      total_amount: 1.5,
      paid_at: null,
      status: 'delivered',
      ...over,
    };
  }

  it('separates two guests and their paid/unpaid halves', () => {
    const bills = splitGuestBills(
      [
        line({ id: 'a', total_amount: 1.5, paid_at: '2026-12-08T10:00:00Z' }),
        line({ id: 'b', total_amount: 2.0 }),
        line({ id: 'c', guest_id: 'g2', guest_label: 'سارة', total_amount: 3.0 }),
      ],
      'BHD'
    );
    expect(bills).toHaveLength(2);
    const ahmed = bills.find((b) => b.label === 'أحمد')!;
    expect(ahmed.total).toBe(3.5);
    expect(ahmed.paid).toBe(1.5);
    expect(ahmed.unpaid).toBe(2);
    expect(ahmed.unpaidOrderIds).toEqual(['b']);
    expect(bills.find((b) => b.label === 'سارة')!.unpaid).toBe(3);
  });

  it('ignores a cancelled order', () => {
    const bills = splitGuestBills(
      [line({ id: 'a' }), line({ id: 'b', status: 'cancelled', total_amount: 9 })],
      'BHD'
    );
    expect(bills).toHaveLength(1);
    expect(bills[0].total).toBe(1.5);
    expect(bills[0].ordersCount).toBe(1);
  });

  it('falls back to the name when the phone had no guest id', () => {
    const bills = splitGuestBills(
      [line({ guest_id: null, id: 'a' }), line({ guest_id: null, id: 'b' })],
      'BHD'
    );
    expect(bills).toHaveLength(1);
    expect(bills[0].label).toBe('أحمد');
  });

  it('buckets anonymous orders into one بدون اسم row', () => {
    const bills = splitGuestBills(
      [line({ guest_id: null, guest_label: null, id: 'a' }), line({ guest_id: null, guest_label: null, id: 'b' })],
      'BHD'
    );
    expect(bills).toHaveLength(1);
    expect(bills[0].label).toBe('بدون اسم');
    expect(bills[0].ordersCount).toBe(2);
    expect(bills[0].total).toBe(3);
  });

  it('rounds the split to the currency decimals', () => {
    const bills = splitGuestBills(
      [line({ id: 'a', total_amount: 0.1 }), line({ id: 'b', total_amount: 0.2 })],
      'BHD'
    );
    expect(bills[0].total).toBe(0.3);
  });
});
