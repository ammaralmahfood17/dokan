import { describe, expect, it } from 'vitest';
import { normalizeMapLink, normalizeStoreLink } from '@/lib/storefront-links';

/**
 * Wave 0 shop links (2026-12-10). Every case is a string a merchant actually
 * types on a phone: a handle, a domain without a scheme, a full URL, or junk.
 */
describe('normalizeStoreLink', () => {
  it('adds https:// to a bare domain (the common case)', () => {
    expect(normalizeStoreLink('instagram.com/yucca_ksa')).toBe('https://instagram.com/yucca_ksa');
  });

  it('turns a handle into a profile URL when the platform is known', () => {
    expect(normalizeStoreLink('@yucca_ksa', 'instagram')).toBe('https://instagram.com/yucca_ksa');
    expect(normalizeStoreLink('@yucca', 'tiktok')).toBe('https://tiktok.com/@yucca');
  });

  it('leaves a full https URL alone', () => {
    expect(normalizeStoreLink('https://www.instagram.com/yucca_ksa')).toBe(
      'https://www.instagram.com/yucca_ksa'
    );
  });

  it('refuses a non-http scheme — a javascript: href is an injection, not a link', () => {
    expect(normalizeStoreLink('javascript:alert(1)')).toBeNull();
    expect(normalizeStoreLink('data:text/html,<script>1</script>')).toBeNull();
  });

  it('refuses junk that is not a hostname', () => {
    expect(normalizeStoreLink('كوفي')).toBeNull();
    expect(normalizeStoreLink('')).toBeNull();
    expect(normalizeStoreLink(null)).toBeNull();
  });
});

describe('normalizeMapLink', () => {
  it('accepts a maps share link and a bare domain', () => {
    expect(normalizeMapLink('https://maps.app.goo.gl/abc')).toBe('https://maps.app.goo.gl/abc');
    expect(normalizeMapLink('maps.google.com/?q=1')).toBe('https://maps.google.com/?q=1');
  });
});
