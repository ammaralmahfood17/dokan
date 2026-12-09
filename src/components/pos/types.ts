/** Shared types for the POS (cashier) redesign — Polaris style. */

/** One cart line. `key` merges product + sorted addon ids so identical
 *  configurations stack. Logic lives in pos-client; components only render. */
export type PosLine = {
  key: string;
  productId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
  optionIds: string[];
  addonLabels: string[];
};

/** How the cashier collected the money. Recorded on the order (payment_method). */
export type PaymentMethod = 'cash' | 'benefitpay';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'نقدي',
  benefitpay: 'BenefitPay',
};

/**
 * One line of a split payment. The POS collects these, the server re-checks the sum
 * against its own priced total (`settle_order_payments`), so the amounts here are a
 * request, never a fact.
 */
export type PaymentTender = { method: PaymentMethod; amount: number };
