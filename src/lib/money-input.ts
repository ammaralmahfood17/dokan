/**
 * Money input normalisation — see the docblock below.
 *
 * Lives in lib/ rather than beside the sheet so the rules can be tested without a DOM: the
 * cashier types what the customer hands over, and a wrong parse is a wrong sale.
 */
/**
 * Normalise what the cashier typed into a money string.
 *
 * Audit 2026-12-27 §12: the field was `replace(/[^0-9.]/g, '')`, so a typed comma vanished
 * («1,500» became 1500 instead of 1.500), Arabic-Indic digits were wiped out entirely, and
 * nothing capped the fraction at the currency's decimals (0.1234 typed on a 3-decimal store
 * reached the RPC and was rejected there — after the customer had already paid).
 *
 * A comma is read as a decimal separator only when it is unambiguous: one comma, no dot, and
 * at most `decimals` digits after it. Otherwise it is a thousands separator and drops out.
 */
export function normaliseMoneyInput(raw: string, decimals: number): string {
  const toAscii = (s: string) =>
    s
      .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  let s = toAscii(raw).replace(/[\u066c\s]/g, '').replace(/[^0-9.,]/g, '');
  if (!s.includes('.') && s.split(',').length === 2 && s.split(',')[1].length <= decimals) {
    s = s.replace(',', '.');
  }
  s = s.replace(/,/g, '');
  const firstDot = s.indexOf('.');
  if (firstDot === -1) return s;
  const intPart = s.slice(0, firstDot);
  const fracPart = s.slice(firstDot + 1).replace(/\./g, '').slice(0, Math.max(decimals, 0));
  return decimals === 0 ? intPart : `${intPart}.${fracPart}`;
}
