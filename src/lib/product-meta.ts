/**
 * Dish metadata the customer reads on the card (Wave 0, 2026-12-10):
 * calories and allergens. Kept pure and separate from the form so the parsing
 * rules are asserted without a DOM — the repo's vitest is `environment: node`.
 */

/** What the card will show before it stops being a card. */
export const MAX_ALLERGENS = 10;
/** A chip longer than this wraps the row on a 390px phone. */
export const MAX_ALLERGEN_LENGTH = 30;

/**
 * «جلوتين، مكسرات , حليب» → ['جلوتين','مكسرات','حليب'].
 * Accepts the Arabic comma as well as the Latin one, because a merchant typing
 * on an Arabic keyboard produces «،» and would otherwise get ONE chip reading
 * «جلوتين، مكسرات». Case is preserved: «Nuts» is the merchant's word.
 * Duplicates are dropped (the same chip twice reads as a rendering bug).
 */
export function parseAllergens(input: string | null | undefined): string[] {
  if (!input) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input.split(/[,،\n]/)) {
    const value = raw.trim().slice(0, MAX_ALLERGEN_LENGTH);
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length === MAX_ALLERGENS) break;
  }
  return out;
}

/** The inverse, for filling the form when editing an existing product. */
export function formatAllergens(list: string[] | null | undefined): string {
  return (list ?? []).join('، ');
}

/**
 * Calories: empty = not shown (null), anything else must be a whole,
 * non-negative number. Returns the error message or null.
 */
export function calorieError(input: string | null | undefined): string | null {
  const raw = (input ?? '').trim();
  if (!raw) return null;
  if (!/^\d+$/.test(raw)) return 'السعرات رقم صحيح (مثال: 240)';
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value > 10000) return 'السعرات رقم واقعي (أقل من 10000)';
  return null;
}

/** ''/trimmed-empty → null, otherwise the integer the column stores. */
export function parseCalories(input: string | null | undefined): number | null {
  const raw = (input ?? '').trim();
  if (!raw || calorieError(raw) !== null) return null;
  return Number(raw);
}
