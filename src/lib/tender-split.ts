/**
 * Split tender — the third piece of Phase 0: an order paid with more than one
 * method (0.300 cash + 1.200 benefitpay is the normal Bahraini case, not an edge).
 *
 * This module decides *whether a set of tenders settles a bill* and what the change
 * is; it writes nothing. The rules come from spec 40 §4:
 *
 *  1. Every tender is a positive amount in fils.
 *  2. The sum must cover the ROUNDED total, never the raw one — a 0.055 step means
 *     the customer owes 0.05, and demanding 0.055 is a bug the receipt shows.
 *  3. Overpayment is only possible in cash: a card terminal charges the requested
 *     amount, so "1.500 benefitpay for a 1.200 bill" is a fat finger, not change.
 *  4. Change can never exceed the cash actually handed over — otherwise the till
 *     gives back money it never received.
 */
import { roundTotal, toFils, type RoundingInput, type TenderMethod } from './cash-rounding';

export interface Tender {
  method: TenderMethod;
  amount: number;
  /** What the customer physically handed over; only meaningful for cash. */
  tendered?: number;
}

export type TenderErrorCode =
  | 'EMPTY'
  | 'BAD_AMOUNT'
  | 'SHORT'
  | 'OVERPAY_WITHOUT_CASH'
  | 'CHANGE_EXCEEDS_CASH';

export type TenderCheck =
  | {
      ok: true;
      roundedTotal: number;
      delta: number;
      /** Sum of the tenders. */
      paid: number;
      change: number;
      methods: TenderMethod[];
    }
  | { ok: false; code: TenderErrorCode; shortfall?: number };

export function checkTenders(
  total: number,
  tenders: readonly Tender[],
  profile: RoundingInput
): TenderCheck {
  if (!tenders.length) return { ok: false, code: 'EMPTY' };

  for (const t of tenders) {
    if (!Number.isFinite(t.amount) || toFils(t.amount) <= 0) {
      return { ok: false, code: 'BAD_AMOUNT' };
    }
    if (t.tendered !== undefined && (!Number.isFinite(t.tendered) || toFils(t.tendered) < 0)) {
      return { ok: false, code: 'BAD_AMOUNT' };
    }
  }

  const cardShare = tenders
    .filter((t) => t.method !== 'cash')
    .reduce((sum, t) => sum + t.amount, 0);
  const cashShare = Math.max(0, total - cardShare);
  const { roundedTotal, delta } = roundTotal(
    total,
    profile,
    profile?.onlyCash ? { method: cashShare > 0 ? 'cash' : tenders[0].method, cashShare } : {}
  );
  const paidFils = tenders.reduce((sum, t) => sum + toFils(t.amount), 0);
  const dueFils = toFils(roundedTotal);
  const changeFils = paidFils - dueFils;

  if (changeFils < 0) {
    return { ok: false, code: 'SHORT', shortfall: (dueFils - paidFils) / 1000 };
  }
  if (changeFils === 0) {
    return {
      ok: true,
      roundedTotal,
      delta,
      paid: paidFils / 1000,
      change: 0,
      methods: tenders.map((t) => t.method),
    };
  }

  const cashFils = tenders
    .filter((t) => t.method === 'cash')
    .reduce((sum, t) => sum + toFils(t.amount), 0);
  if (!cashFils) return { ok: false, code: 'OVERPAY_WITHOUT_CASH' };
  if (changeFils > cashFils) return { ok: false, code: 'CHANGE_EXCEEDS_CASH' };

  return {
    ok: true,
    roundedTotal,
    delta,
    paid: paidFils / 1000,
    change: changeFils / 1000,
    methods: tenders.map((t) => t.method),
  };
}
