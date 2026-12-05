/**
 * The «جديد» badge: a product added in the last 48 hours is marked as new on the
 * public menu, and the merchant can switch that mark off per product
 * (`products.show_new_badge`).
 *
 * PURE and time-injected so it is testable without freezing the clock: the
 * caller passes `now`, the menu passes nothing.
 *
 * Two rules the badge must keep:
 *   - 48h is measured from `created_at` and is HALF-OPEN: exactly 48h old is no
 *     longer new (a badge that lingers a minute past its window looks like a bug
 *     to the merchant who expected it gone).
 *   - A merchant's «off» wins over the clock. `show_new_badge = false` hides it
 *     immediately, which is the point of the switch — waiting 48h to remove a
 *     wrong badge is not a feature.
 */

export const NEW_BADGE_WINDOW_MS = 48 * 60 * 60 * 1000;

export function isNewProduct(
  product: { created_at?: string | null; show_new_badge?: boolean | null },
  now: number = Date.now()
): boolean {
  if (product.show_new_badge === false) return false;
  if (!product.created_at) return false;
  const created = Date.parse(product.created_at);
  if (Number.isNaN(created)) return false;
  const age = now - created;
  // A timestamp in the future (clock skew between the DB and the browser) is not
  // "new forever" — it is a value we cannot date, so we do not badge it.
  return age >= 0 && age < NEW_BADGE_WINDOW_MS;
}
