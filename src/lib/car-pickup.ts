/**
 * Car pickup (PROD-02b, 2026-12-31) — the normalisers the API uses on the way in
 * and the screens use to pre-check, so a bad plate never becomes a 500 from a
 * CHECK constraint. Every function returns null for "not provided / unusable"
 * rather than throwing.
 */

export const PAYMENT_PREFERENCES = ['cash', 'benefitpay'] as const;
export type PaymentPreference = (typeof PAYMENT_PREFERENCES)[number];

/** Digits only. Bahrain is 8 digits, with 973 in front 11 — 6..20 is generous but bounded. */
export function normalisePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/[^\d]/g, '');
  if (digits.length < 6 || digits.length > 20) return null;
  return digits;
}

/** Plate as typed: collapsed spaces, upper-cased, ≤16 chars (the DB CHECK matches). */
export function normalisePlate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const plate = raw.trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 16);
  return plate.length > 0 ? plate : null;
}

/** One line for the staff, e.g. «كامري بيضا». ≤80 chars. */
export function normaliseCarDescription(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim().replace(/\s+/g, ' ').slice(0, 80);
  return text.length > 0 ? text : null;
}

export function normalisePaymentPreference(raw: unknown): PaymentPreference | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase();
  return (PAYMENT_PREFERENCES as readonly string[]).includes(value) ? (value as PaymentPreference) : null;
}

/** What the staff read out: «كامري بيضا · 3869 68» (either part may be absent). */
export function carSummary(plate?: string | null, description?: string | null): string | null {
  const parts = [description?.trim(), plate?.trim()].filter((p): p is string => Boolean(p && p.length > 0));
  return parts.length > 0 ? parts.join(' · ') : null;
}
