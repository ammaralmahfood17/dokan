import { describe, expect, it } from 'vitest';
import { boardNumber, shapeBoard, type BoardOrder } from './status-board';

const TTL = 15;
const NOW = Date.parse('2026-12-10T12:00:00+03:00');
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

const row = (over: Partial<BoardOrder>): BoardOrder => ({
  order_number: 1,
  status: 'preparing',
  ready_at: null,
  created_at: minutesAgo(5),
  ...over,
});

describe('shapeBoard', () => {
  it('puts a ready order in the ready section and keeps it inside the TTL', () => {
    const out = shapeBoard([row({ order_number: 42, status: 'ready', ready_at: minutesAgo(3) })], TTL, NOW);
    expect(out.ready).toEqual([42]);
    expect(out.preparing).toEqual([]);
  });

  it('drops a ready order once the TTL has passed', () => {
    const out = shapeBoard([row({ order_number: 42, status: 'ready', ready_at: minutesAgo(16) })], TTL, NOW);
    expect(out.ready).toEqual([]);
  });

  it('keeps a ready order exactly at the TTL boundary', () => {
    const out = shapeBoard([row({ order_number: 7, status: 'ready', ready_at: minutesAgo(15) })], TTL, NOW);
    expect(out.ready).toEqual([7]);
  });

  it('never shows a ready order with no ready stamp', () => {
    const out = shapeBoard([row({ order_number: 9, status: 'ready', ready_at: null })], TTL, NOW);
    expect(out.ready).toEqual([]);
    expect(out.preparing).toEqual([]);
  });

  it('treats pending as «being prepared» — a paid order must never be invisible', () => {
    const out = shapeBoard([row({ order_number: 11, status: 'pending' })], TTL, NOW);
    expect(out.preparing).toEqual([11]);
  });

  it('orders ready newest-first and preparing oldest-first', () => {
    const out = shapeBoard(
      [
        row({ order_number: 1, status: 'ready', ready_at: minutesAgo(4) }),
        row({ order_number: 2, status: 'ready', ready_at: minutesAgo(1) }),
        row({ order_number: 3, status: 'preparing', created_at: minutesAgo(2) }),
        row({ order_number: 4, status: 'preparing', created_at: minutesAgo(9) }),
      ],
      TTL,
      NOW
    );
    expect(out.ready).toEqual([2, 1]);
    expect(out.preparing).toEqual([4, 3]);
  });

  it('ignores orders that have left the shop', () => {
    const out = shapeBoard(
      [
        row({ order_number: 1, status: 'delivered' }),
        row({ order_number: 2, status: 'cancelled' }),
      ],
      TTL,
      NOW
    );
    expect(out.ready).toEqual([]);
    expect(out.preparing).toEqual([]);
  });
});

describe('boardNumber', () => {
  it('pads to three digits and never truncates', () => {
    expect(boardNumber(7)).toBe('007');
    expect(boardNumber(42)).toBe('042');
    expect(boardNumber(1234)).toBe('1234');
  });
});
