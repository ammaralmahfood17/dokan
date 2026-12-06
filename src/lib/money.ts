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
  // One formatter, not two. `utils.formatMoney` used to carry the rounding and
  // the bidi isolates while this copy carried neither, so a component importing
  // the wrong module printed an unrounded value or «0.900 BHD» that bidi could
  // reorder inside an RTL sentence. Both now resolve to the behaviour below.
  const parts = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    currencyDisplay: "code",
  });
  // Currency decimals come from Intl (BHD 3, SAR 2) instead of a local table.
  const decimals = parts.resolvedOptions().maximumFractionDigits ?? 2;
  const factor = 10 ** decimals;
  const rounded = Number.isFinite(amount)
    ? Math.round((amount + Number.EPSILON) * factor) / factor
    : 0;
  const p = moneyParts(rounded || 0, currency);
  // LRI…PDI keeps "0.900 BHD" reading number-then-unit inside RTL text.
  return `\u2066${p.value} ${p.currency}\u2069`;
};
