import { describe, expect, it } from 'vitest';
import { isNewProduct, NEW_BADGE_WINDOW_MS } from './product-new';

const NOW = Date.parse('2026-12-05T12:00:00.000Z');
const at = (msAgo: number) => new Date(NOW - msAgo).toISOString();

describe('isNewProduct', () => {
  it('marks a product created a minute ago', () => {
    expect(isNewProduct({ created_at: at(60_000) }, NOW)).toBe(true);
  });

  it('marks a product created one hour under the window', () => {
    expect(isNewProduct({ created_at: at(NEW_BADGE_WINDOW_MS - 1) }, NOW)).toBe(true);
  });

  it('drops the badge exactly at 48 hours (half-open window)', () => {
    expect(isNewProduct({ created_at: at(NEW_BADGE_WINDOW_MS) }, NOW)).toBe(false);
  });

  it('drops the badge for an older product', () => {
    expect(isNewProduct({ created_at: at(NEW_BADGE_WINDOW_MS * 3) }, NOW)).toBe(false);
  });

  it('honours the merchant switch: show_new_badge = false wins over the clock', () => {
    expect(isNewProduct({ created_at: at(60_000), show_new_badge: false }, NOW)).toBe(false);
  });

  it('shows the badge when the switch is true or absent', () => {
    expect(isNewProduct({ created_at: at(60_000), show_new_badge: true }, NOW)).toBe(true);
    expect(isNewProduct({ created_at: at(60_000), show_new_badge: null }, NOW)).toBe(true);
  });

  it('never badges a product with no created_at (legacy rows, POS inserts)', () => {
    expect(isNewProduct({}, NOW)).toBe(false);
    expect(isNewProduct({ created_at: null }, NOW)).toBe(false);
  });

  it('never badges an unparseable timestamp', () => {
    expect(isNewProduct({ created_at: 'not a date' }, NOW)).toBe(false);
  });

  it('never badges a timestamp in the future (clock skew is not "new forever")', () => {
    expect(isNewProduct({ created_at: at(-60_000) }, NOW)).toBe(false);
  });
});
