import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The typeface is Noto Sans Arabic (SIL OFL 1.1) since 2026-10-26, replacing the
 * Thmanyah faces whose licence forbade subsetting AND hosting — which is why the LCP
 * element's font used to sit at 158KB inside an inlined sheet (docs/performance.md).
 *
 * OFL allows both, so the payload is now two preloadable, cacheable files. These
 * assertions are what stops a regression back to an inlined blob, an unsubsetted
 * file, or a third-party font host.
 */
// The hash in the filename is what makes the immutable Cache-Control below safe.
const ARABIC = 'public/fonts/noto-sans-arabic-arabic-30c151ad.woff2';
const LATIN = 'public/fonts/noto-sans-arabic-latin-61a766a2.woff2';
const CSS = readFileSync('src/app/globals.css', 'utf8');
const LAYOUT = readFileSync('src/app/layout.tsx', 'utf8');

describe('typeface payload', () => {
  it('ships two subset files under a 110KB total', () => {
    expect(existsSync(ARABIC)).toBe(true);
    expect(existsSync(LATIN)).toBe(true);
    const total = statSync(ARABIC).size + statSync(LATIN).size;
    expect(total).toBeLessThan(110_000); // 91,976 today
  });

  it('preloads the Arabic range, because the LCP element is a heading in it', () => {
    expect(LAYOUT).toMatch(/rel="preload"[\s\S]{0,160}noto-sans-arabic-arabic-[0-9a-f]{8}\.woff2/);
    expect(LAYOUT).toMatch(/as="font"/);
  });

  it('declares the family once, variable, with unicode ranges', () => {
    expect(CSS).toMatch(/--font-sans:\s*"Noto Sans Arabic"/);
    expect(CSS).toContain('font-weight: 100 900;');
    expect(CSS).toMatch(/unicode-range:[^;]*U\+0600-06FF/);
  });

  it('never inlines font data and never fetches from a third-party host', () => {
    expect(CSS).not.toContain('data:font');
    expect(CSS).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    expect(CSS).toMatch(/url\("\/fonts\/noto-sans-arabic-arabic-[0-9a-f]{8}\.woff2"\)/);
  });

  it('ships the OFL licence next to the files, as the OFL requires', () => {
    const ofl = readFileSync('public/fonts/OFL.txt', 'utf8');
    expect(ofl).toMatch(/SIL OPEN FONT LICENSE/i);
  });
});
