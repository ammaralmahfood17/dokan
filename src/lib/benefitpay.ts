/**
 * BenefitPay scan-to-pay QR (ADR 0008).
 *
 * The payload is plain JSON — `{"iban":"BH…","amount":"3.200"}` — and BENEFIT
 * does not document it. Verified 2026-12-06: a QR generated here, for the same
 * IBAN with a different amount, was accepted by the app with the amount
 * prefilled. Because an app update can change that without notice, the format
 * lives in this ONE module and is enabled per store by the presence of an IBAN:
 * no IBAN → no QR → cash as before.
 *
 * Nothing here is a secret: the IBAN is printed in the QR by design.
 */

/** Bahrain: BH + 2 check digits + 4 bank code + 14 alphanumeric = 22 chars. */
export const BH_IBAN_RE = /^BH[0-9]{2}[A-Z]{4}[0-9A-Z]{14}$/;

/** Trim, drop spaces, uppercase — what a paste from a bank app looks like. */
export function normaliseIban(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

/**
 * The IBAN as a human reads it off a bank app: groups of four.
 * Display only — copying always uses the unspaced form, because a space inside
 * an IBAN is a support ticket waiting to happen.
 */
export function formatIban(raw: string): string {
  const iban = normaliseIban(raw);
  return iban.replace(/(.{4})(?=.)/g, '$1 ');
}

/**
 * ISO 13616 mod-97. The regex alone is not enough: a single mistyped digit keeps
 * the shape and sends money to a stranger's account.
 */
export function isValidIban(raw: string): boolean {
  const iban = normaliseIban(raw);
  if (!BH_IBAN_RE.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  const digits = rearranged.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  // ~60 digits: accumulate the remainder instead of parsing the whole number.
  let remainder = 0;
  for (const ch of digits) remainder = (remainder * 10 + Number(ch)) % 97;
  return remainder === 1;
}

/**
 * The amount as the payload carries it: a string with three decimals.
 * Rounded here (not left to Intl) because the app reads the literal.
 */
export function payloadAmount(amount: number, currency = 'BHD'): string {
  if (currency !== 'BHD') throw new Error('BENEFITPAY_IS_BHD_ONLY');
  const rounded = Number.isFinite(amount)
    ? Math.round((amount + Number.EPSILON) * 1000) / 1000
    : 0;
  return Math.max(0, rounded).toFixed(3);
}

/**
 * What the QR encodes. Key order matches the merchant's own QR (`iban`, then
 * `amount`) — the one shape verified against the live app.
 */
export function buildBenefitPayPayload(
  iban: string,
  amount: number,
  currency = 'BHD'
): string {
  const normalised = normaliseIban(iban);
  if (!isValidIban(normalised)) throw new Error('INVALID_IBAN');
  return JSON.stringify({ iban: normalised, amount: payloadAmount(amount, currency) });
}
