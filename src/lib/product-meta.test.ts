import { describe, expect, it } from 'vitest';
import {
  MAX_ALLERGENS,
  calorieError,
  formatAllergens,
  parseAllergens,
  parseCalories,
} from '@/lib/product-meta';

/**
 * Wave 0 dish metadata (2026-12-10). These assertions exist because each case
 * below is something a merchant will actually type on a phone in the shop.
 */
describe('parseAllergens', () => {
  it('splits on both the Arabic and the Latin comma', () => {
    expect(parseAllergens('جلوتين، مكسرات , حليب')).toEqual(['جلوتين', 'مكسرات', 'حليب']);
  });

  it('drops empties, trims, and keeps the merchant’s own casing', () => {
    expect(parseAllergens('  Nuts ,, , Gluten ')).toEqual(['Nuts', 'Gluten']);
  });

  it('de-duplicates case-insensitively — the same chip twice is a bug, not data', () => {
    expect(parseAllergens('Nuts, nuts, NUTS')).toEqual(['Nuts']);
  });

  it('treats a newline as a separator (paste from a spreadsheet)', () => {
    expect(parseAllergens('gluten\nnuts')).toEqual(['gluten', 'nuts']);
  });

  it('caps the list and each chip at the lengths the card can render', () => {
    const many = Array.from({ length: MAX_ALLERGENS + 5 }, (_, i) => `a${i}`).join(', ');
    expect(parseAllergens(many)).toHaveLength(MAX_ALLERGENS);
    expect(parseAllergens('x'.repeat(80))[0]).toHaveLength(30);
  });

  it('returns [] for null/empty rather than [""]', () => {
    expect(parseAllergens(null)).toEqual([]);
    expect(parseAllergens('   ')).toEqual([]);
  });
});

describe('formatAllergens', () => {
  it('round-trips through the form', () => {
    const list = parseAllergens('جلوتين، مكسرات');
    expect(parseAllergens(formatAllergens(list))).toEqual(list);
  });

  it('handles null', () => {
    expect(formatAllergens(null)).toBe('');
  });
});

describe('calorieError / parseCalories', () => {
  it('accepts empty as «not shown»', () => {
    expect(calorieError('')).toBeNull();
    expect(parseCalories('')).toBeNull();
  });

  it('accepts a whole number, including 0 (water is a real value)', () => {
    expect(calorieError('240')).toBeNull();
    expect(parseCalories('0')).toBe(0);
    expect(parseCalories('240')).toBe(240);
  });

  it('rejects decimals, negatives, and text', () => {
    expect(calorieError('12.5')).not.toBeNull();
    expect(calorieError('-3')).not.toBeNull();
    expect(calorieError('كثير')).not.toBeNull();
    expect(parseCalories('12.5')).toBeNull();
  });

  it('rejects an implausible number instead of storing it', () => {
    expect(calorieError('99999')).not.toBeNull();
  });
});
