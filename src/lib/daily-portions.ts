/**
 * «كميات اليوم» — the daily-portion count sheet.
 *
 * A daily-stock product (`products.daily_stock`) is counted every trading day:
 * the number staff type is «what is left TODAY», stored with `stock_day` so a
 * new day starts sold out until someone counts. The sheet posts every row in
 * ONE `set_daily_portions` call — the same transaction stamps today's business
 * date onto each product.
 */
import type { Product } from '@/lib/types';

/** What the sheet holds per row: the raw input, '' = not counted (skipped). */
export type DailyPortionRow = { product_id: string; quantity: string };

export type DailyPortionItem = { product_id: string; quantity: number };

/** The number to prefill for a daily product: only when it was counted TODAY. */
export function dailyPortionValue(
  p: Pick<Product, 'stock' | 'daily_stock' | 'stock_day'>,
  businessDate: string | null
): string {
  if (!p.daily_stock) return '';
  if (!businessDate || p.stock_day !== businessDate) return '';
  return p.stock == null ? '' : String(p.stock);
}

/**
 * Turn the sheet's rows into the RPC payload. Rows left blank are skipped on
 * purpose (a product nobody counted stays sold out, it is not zeroed by
 * accident); at least one number must be present, and each must be 0–9999 —
 * the same bound `set_daily_portions` enforces server-side.
 */
export function validateDailyPortions(
  rows: DailyPortionRow[]
): { ok: true; items: DailyPortionItem[] } | { ok: false; message: string } {
  const items: DailyPortionItem[] = [];
  for (const row of rows) {
    const raw = row.quantity.trim();
    if (!raw) continue;
    if (!/^[0-9]{1,4}$/.test(raw)) {
      return { ok: false, message: 'أدخل عدداً صحيحاً من 0 إلى 9999' };
    }
    items.push({ product_id: row.product_id, quantity: Number(raw) });
  }
  if (items.length === 0) {
    return { ok: false, message: 'أدخل كمية صنف واحد على الأقل' };
  }
  return { ok: true, items };
}

/** RPC error code → what the merchant reads. */
export function dailyPortionsErrorMessage(error: { message?: string; code?: string } | null): string {
  const named = (error?.message ?? '').trim();
  if (named === 'PRODUCT_NOT_FOUND') return 'أحد الأصناف لم يعد كمية يومية — أعد فتح الصفحة';
  if (named === 'INVALID_QUANTITY') return 'الكمية يجب أن تكون رقماً صحيحاً من 0 إلى 9999';
  if (named === 'INVALID_LINE') return 'طلب غير صالح — أعد فتح الصفحة';
  if (named === 'not authorized' || error?.code === '42501') return 'ما عندك صلاحية تعديل الكميات';
  return 'فشل حفظ كميات اليوم';
}
