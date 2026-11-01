/**
 * Money, one source of truth (Design System v2.0 §3.5).
 *
 * The previous helper formatted a DECIMAL and appended the code by hand, which
 * is why a second manual append anywhere produced «1.500 BHD BHD». moneyParts
 * asks Intl for the parts and keeps the value/currency split, so a caller can
 * never double the unit and every surface reads «1.500 BHD».
 */
export function moneyParts(amount: number, currency = "BHD") {
  const parts = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    currencyDisplay: "code",
  }).formatToParts(Number.isFinite(amount) ? amount : 0);
  const value = parts
    .filter((p) => p.type !== "currency" && p.type !== "literal")
    .map((p) => p.value)
    .join("");
  return { value, currency };
}

export const formatMoney = (amount: number, currency = "BHD") => {
  const p = moneyParts(amount, currency);
  return `${p.value} ${p.currency}`;
};
