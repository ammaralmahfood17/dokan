/**
 * Cash rounding — the arithmetic half of Phase 0 (spec 10 R-4.4 / spec 40 §4).
 *
 * BHD has three decimals, so every amount is a whole number of fils and every
 * rounding step the database accepts (0.005 / 0.010 / 0.050 / 0.100) is a whole
 * number of fils too. That is the whole reason this module exists: doing it in
 * floats gives 0.1 + 0.2 = 0.30000000000000004 on a receipt, and the paid-vs-total
 * test then fails on money the customer actually handed over.
 *
 * The rules this encodes, in order:
 *  1. `total` is the priced truth. Rounding never changes it; it yields a
 *     `roundedTotal` (what the customer pays) plus the signed `delta`.
 *  2. `mode: 'half_up'` rounds to the nearest step, ties AWAY from zero.
 *     `mode: 'up'` always moves away from zero (a till that never gives change).
 *  3. `onlyCash` rounds the cash share alone: a card payment is never rounded,
 *     and a mixed order keeps its card part exact.
 *  4. The tolerance for "was this paid?" is half a step under half_up and a whole
 *     step under up — the widest the rounding can legitimately move the total.
 *     Anything beyond it is a short payment, not arithmetic.
 */

export const FILS_PER_BHD = 1000;

export type RoundingPrecision = 0.005 | 0.01 | 0.05 | 0.1;
export type RoundingMode = 'half_up' | 'up';
export type TenderMethod = 'cash' | 'benefitpay' | 'link' | 'other';

export interface RoundingProfile {
  precision: RoundingPrecision;
  mode: RoundingMode;
  onlyCash: boolean;
}

/** A payment method the caller can round against; `null` means "no profile". */
export type RoundingInput = RoundingProfile | null | undefined;

export function toFils(amount: number): number {
  // toFixed(3) first: 1.005 * 1000 is 1004.9999999999999 in binary floating point.
  return Math.round(Number(amount.toFixed(3)) * FILS_PER_BHD);
}

export function fromFils(fils: number): number {
  return Math.round(fils) / FILS_PER_BHD;
}

export function stepFils(precision: RoundingPrecision): number {
  return Math.round(precision * FILS_PER_BHD);
}

function roundAwayFromZero(value: number, step: number, mode: RoundingMode): number {
  const sign = value < 0 ? -1 : 1;
  const magnitude = Math.abs(value);
  const remainder = magnitude % step;
  if (remainder === 0) return value;
  const down = magnitude - remainder;
  const rounded =
    mode === 'up' || remainder * 2 >= step ? down + step : down;
  return sign * rounded;
}

export interface RoundingResult {
  /** What the customer actually pays, in BHD. */
  roundedTotal: number;
  /** roundedTotal − total, signed, in BHD. */
  delta: number;
}

/**
 * Round an order total for the given profile.
 *
 * `opts.cashShare` is the cash part of a mixed tender; when `onlyCash` is set the
 * card part is carried through untouched (defaults to the whole total, i.e. a
 * cash-only sale). Without a profile this is the identity function.
 */
export function roundTotal(
  total: number,
  profile: RoundingInput,
  opts: { method?: TenderMethod; cashShare?: number } = {}
): RoundingResult {
  const totalFils = toFils(total);
  if (!profile) return { roundedTotal: fromFils(totalFils), delta: 0 };

  const step = stepFils(profile.precision);
  const shouldRound =
    !profile.onlyCash || opts.method === undefined || opts.method === 'cash';

  if (!shouldRound) return { roundedTotal: fromFils(totalFils), delta: 0 };

  const cashFils = opts.cashShare === undefined ? totalFils : toFils(opts.cashShare);
  const cashRounded = roundAwayFromZero(cashFils, step, profile.mode);
  const roundedFils = totalFils - cashFils + cashRounded;
  return { roundedTotal: fromFils(roundedFils), delta: fromFils(roundedFils - totalFils) };
}

/** The widest a legitimate rounding can move a total, in BHD. */
export function paidTolerance(profile: RoundingInput): number {
  if (!profile) return 0;
  const step = stepFils(profile.precision);
  return fromFils(profile.mode === 'up' ? step : Math.floor(step / 2));
}

export type PaymentVerdict = 'exact' | 'accepted' | 'short' | 'over';

/**
 * Did the money handed over settle the bill?
 *
 * `paid` is compared against the rounded total, so a customer who pays the rounded
 * amount is 'exact', not 'over'. The old behaviour — comparing against the unrounded
 * total — reports a 0.017 overpayment on a 0.333 bill rounded to 0.35.
 */
export function classifyPayment(
  total: number,
  paid: number,
  profile: RoundingInput,
  opts: { method?: TenderMethod; cashShare?: number } = {}
): PaymentVerdict {
  const { roundedTotal } = roundTotal(total, profile, opts);
  const diff = toFils(paid) - toFils(roundedTotal);
  if (diff === 0) return 'exact';
  const tolerance = toFils(paidTolerance(profile));
  if (Math.abs(diff) <= tolerance) return 'accepted';
  return diff < 0 ? 'short' : 'over';
}
