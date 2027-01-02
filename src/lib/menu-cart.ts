import { currencyDecimals, money } from '@/lib/utils';
import {
  availableChoices,
  effectiveBounds,
  selectedChoices,
  validateOptionSelection,
} from '@/lib/product-options';
import type {
  CartLine,
  Category,
  MyOrderItem,
  OrderItemOption,
  ProductOptionGroup,
  ProductWithOptions,
} from '@/lib/types';
import { remainingStock } from '@/lib/product-stock';

/**
 * The public menu's cart and browsing rules, as pure functions.
 *
 * WHY THIS EXISTS (architecture review 2026-10-13, wave 4): `menu-client.tsx`
 * is the busiest component in the product — every QR scan lands on it — and it
 * held these rules inline in a 1038-line client component with no unit coverage
 * at all. The rules are the part a customer feels when they are wrong: a cart
 * line that does not merge, a sold-out item that gets queued, a quick-note that
 * loses its separator, an option group that lets you pick three when it allows
 * one.
 *
 * Everything here is pure, so it is tested directly (menu-cart.test.ts) instead
 * of only through a browser.
 */

/**
 * Identity of a cart line: the product, the chosen varieties (order-insensitive)
 * and the note.
 *
 * A product added without the picker (quick-add) must land on the SAME key as
 * the same product added through the picker with nothing selected — otherwise
 * the customer sees two lines for one item. Both produce `<id>::`, which is why
 * every caller must build the key through this function and never by hand.
 */
export function lineKey(productId: string, optionIds: readonly string[], notes: string): string {
  return `${productId}:${[...optionIds].sort().join(',')}:${notes.trim()}`;
}

/**
 * Cart total, rounded to the project currency's decimals.
 *
 * Typed structurally, not on `CartLine`: the POS cart has its own line shape and
 * must not grow a second, drifting definition of "total".
 */
export function cartTotal(lines: { unitPrice: number; quantity: number }[], currency: string): number {
  // A restored cart is external data (localStorage, an older schema): production
  // logged `e.reduce is not a function` in this exact function when the stored
  // payload was not an array. A cart total must never be able to crash the menu —
  // an empty cart is the honest answer to a shape this code cannot read.
  if (!Array.isArray(lines)) return 0;
  return money(
    lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0),
    currencyDecimals(currency)
  );
}

/** Number of units in the cart (not lines). */
export function cartItemCount(lines: { quantity: number }[]): number {
  if (!Array.isArray(lines)) return 0;
  return lines.reduce((sum, l) => sum + l.quantity, 0);
}

/**
 * Units per product — an O(1) lookup for the product grid.
 *
 * The old `qtyOf(id)` filter ran once per product on every render, so a cart
 * change cost O(products × lines); the menu is rebuilt on every tap.
 */
export function qtyByProduct(lines: { productId: string; quantity: number }[]): Map<string, number> {
  const byProduct = new Map<string, number>();
  for (const l of lines) byProduct.set(l.productId, (byProduct.get(l.productId) ?? 0) + l.quantity);
  return byProduct;
}

/** Units of ONE product currently in the cart. */
export function productQtyInCart(
  lines: { productId: string; quantity: number }[],
  productId: string
): number {
  return lines.filter((l) => l.productId === productId).reduce((sum, l) => sum + l.quantity, 0);
}

/** The key of the most recently added line for a product (the stepper's target). */
export function lastProductLineKey(lines: CartLine[], productId: string): string | undefined {
  return [...lines].reverse().find((l) => l.productId === productId)?.key;
}

/**
 * Add a line: increment the matching one, otherwise append. Returns the new
 * array plus whether it was an increment, because the toast says «زادت الكمية»
 * for one and «أُضيف إلى السلة» for the other.
 */
export function addLine(lines: CartLine[], line: CartLine): { lines: CartLine[]; incremented: boolean } {
  const existing = lines.find((l) => l.key === line.key);
  if (existing) {
    return {
      lines: lines.map((l) => (l.key === line.key ? { ...l, quantity: l.quantity + 1 } : l)),
      incremented: true,
    };
  }
  return { lines: [...lines, line], incremented: false };
}

/** Change one line's quantity; a line that reaches 0 is dropped. */
export function changeQuantity(lines: CartLine[], key: string, delta: number): CartLine[] {
  return lines
    .map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l))
    .filter((l) => l.quantity > 0);
}

/** Drop one line by key — an edited line loses its old identity first. */
export function removeLine(lines: CartLine[], key: string): CartLine[] {
  return lines.filter((l) => l.key !== key);
}

/**
 * Add a line carrying its OWN quantity (the picker's stepper, or an edit).
 *
 * `addLine` exists for the "+" tap and always adds exactly one unit. The picker
 * can submit 3 at once, and an edit must REPLACE rather than increment, so both
 * go through here after `removeLine` when the key changed.
 */
export function addUnits(lines: CartLine[], line: CartLine): CartLine[] {
  const exists = lines.some((l) => l.key === line.key);
  if (!exists) return [...lines, line];
  return lines.map((l) =>
    l.key === line.key ? { ...l, quantity: l.quantity + line.quantity } : l
  );
}

/** Category id + instant search, matching either language's name. */
export function filterMenuProducts(
  products: ProductWithOptions[],
  categoryId: string | 'all',
  query: string
): ProductWithOptions[] {
  let list = products;
  if (categoryId !== 'all') list = list.filter((p) => p.category_id === categoryId);

  const q = query.trim().toLowerCase();
  if (!q) return list;
  return list.filter(
    (p) => p.name.toLowerCase().includes(q) || (p.name_en ?? '').toLowerCase().includes(q)
  );
}

/** Filtered products bucketed by category, computed once per list change. */
export function groupByCategory(products: ProductWithOptions[]): Map<string, ProductWithOptions[]> {
  const byCategory = new Map<string, ProductWithOptions[]>();
  for (const p of products) {
    if (!p.category_id) continue; // uncategorized is handled separately
    const arr = byCategory.get(p.category_id) ?? [];
    arr.push(p);
    byCategory.set(p.category_id, arr);
  }
  return byCategory;
}

/** Only the categories that actually have a product in the current view. */
export function categoriesWithProducts(
  categories: Category[],
  byCategory: Map<string, ProductWithOptions[]>
): Category[] {
  return categories.filter((c) => (byCategory.get(c.id)?.length ?? 0) > 0);
}

/** Products with no category (the category was deleted → SET NULL): stay visible. */
export function uncategorizedProducts(products: ProductWithOptions[]): ProductWithOptions[] {
  return products.filter((p) => !p.category_id);
}

/**
 * Toggle a variety: a single-choice group replaces, a multi group appends up to
 * its bound (and a tap at the bound is ignored rather than dropping the choice).
 */
export function toggleOptionSelection(
  prev: string[],
  group: ProductOptionGroup,
  choiceId: string
): string[] {
  const bounds = effectiveBounds(group);
  const groupIds = new Set(availableChoices(group).map((c) => c.id));
  if (prev.includes(choiceId)) return prev.filter((id) => id !== choiceId);
  if (bounds.max === 1) return [...prev.filter((id) => !groupIds.has(id)), choiceId];
  const picked = availableChoices(group).filter((c) => prev.includes(c.id)).length;
  if (picked >= bounds.max) return prev;
  return [...prev, choiceId];
}

export type BuiltLine = { ok: true; line: CartLine } | { ok: false; message: string };

/**
 * Build the cart line for a picker selection: validate the group rules, price
 * the varieties, round the unit price with the project's decimals.
 *
 * The picker also disables its button while a rule is unmet; the validation
 * runs again here so a stale render can never add a half-configured line.
 */
export function buildPickedLine(
  product: ProductWithOptions,
  groups: ProductOptionGroup[],
  selectedOptionIds: string[],
  notesRaw: string,
  currency: string,
  quantity = 1,
  /** The name the guest is reading on the card (English when the toggle is on). */
  displayName?: string
): BuiltLine {
  const violation = validateOptionSelection(groups, selectedOptionIds);
  if (violation) return { ok: false, message: violation.message };

  const dec = currencyDecimals(currency);
  const options: OrderItemOption[] = selectedChoices(groups, selectedOptionIds).map((c) => ({
    id: c.id,
    name: c.name,
    price: money(Number(c.price), dec),
  }));
  const optionTotal = money(
    options.reduce((sum, o) => sum + o.price, 0),
    dec
  );
  const notes = notesRaw.trim();

  return {
    ok: true,
    line: {
      key: lineKey(product.id, options.map((o) => o.id), notes),
      productId: product.id,
      productName: displayName || product.name,
      unitPrice: money(Number(product.price) + optionTotal, dec),
      quantity: Math.max(1, Math.trunc(quantity)),
      addons: options,
      notes,
    },
  };
}

/** The line a quick-add produces: no varieties, no note, the product's price. */
export function buildQuickLine(
  product: ProductWithOptions,
  currency: string,
  displayName?: string
): CartLine {
  return {
    key: lineKey(product.id, [], ''),
    productId: product.id,
    productName: displayName || product.name,
    unitPrice: money(Number(product.price), currencyDecimals(currency)),
    quantity: 1,
    addons: [],
    notes: '',
  };
}

/** Does this product have anything to choose? If so, quick-add must open the picker. */
export function needsPicker(product: ProductWithOptions): boolean {
  return (product.option_groups || []).some((g) => availableChoices(g).length > 0);
}

/**
 * Rebuild cart lines from a past order («أعد الطلب»).
 *
 * Prices come from the CURRENT menu, never from the stored order: a merchant
 * may have repriced or removed a choice since. A line is skipped (not guessed)
 * when the product is gone/sold out, a stored choice no longer exists or is
 * unavailable, the required groups no longer validate, or stock is 0. Quantity
 * is clamped to what is left on the shelf; the server still re-prices and
 * re-checks atomically, so this pass exists to keep the cart honest, not to
 * authorise the sale.
 */
export function reorderLines(
  items: readonly MyOrderItem[],
  products: readonly ProductWithOptions[],
  currency: string
): { lines: CartLine[]; skipped: number } {
  const decimals = currencyDecimals(currency);
  const byId = new Map(products.map((p) => [p.id, p]));
  let lines: CartLine[] = [];
  let skipped = 0;

  for (const item of items) {
    const product = item.product_id ? byId.get(item.product_id) : undefined;
    if (!product || !product.is_available || item.quantity <= 0) {
      skipped += 1;
      continue;
    }

    const groups = product.option_groups ?? [];
    const choiceById = new Map(
      groups.flatMap((g) => g.option_choices ?? []).map((c) => [c.id, c])
    );
    const chosenIds = Array.isArray(item.addons) ? item.addons.map((a) => a.id) : [];

    // A stored choice that no longer exists (or is off) cannot be reproduced.
    if (chosenIds.some((id) => !choiceById.get(id)?.is_available)) {
      skipped += 1;
      continue;
    }
    if (validateOptionSelection(groups, chosenIds)) {
      skipped += 1;
      continue;
    }

    const chosen = chosenIds.map((id) => choiceById.get(id)!);
    const optionTotal = money(
      chosen.reduce((sum, c) => sum + money(Number(c.price), decimals), 0),
      decimals
    );
    const unitPrice = money(Number(product.price) + optionTotal, decimals);
    const left = remainingStock(product);
    const maxQty = Math.min(99, left === null ? 99 : left);
    if (maxQty < 1) {
      skipped += 1;
      continue;
    }

    const notes = (item.notes ?? '').trim();
    const line: CartLine = {
      key: lineKey(product.id, chosenIds, notes),
      productId: product.id,
      productName: product.name,
      unitPrice,
      quantity: Math.min(item.quantity, maxQty),
      addons: chosen.map((c) => ({
        id: c.id,
        name: c.name,
        price: money(Number(c.price), decimals),
      })),
      notes,
    };
    lines = addUnits(lines, line).map((l) =>
      l.key === line.key ? { ...l, quantity: Math.min(l.quantity, maxQty) } : l
    );
  }

  return { lines, skipped };
}
