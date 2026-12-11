import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The typeface is IBM Plex Sans Arabic (SIL OFL 1.1). Salla's own "Ping AR + LT" stays out:
 * the licence could not be confirmed, so the product ships the documented fallback instead.
 *
 * It ships TWO weights, 400 and 700, because the design system declares exactly those two and
 * the font-weight gate fails anything else. The files are SUBSET (OFL allows it): Arabic block
 * plus presentation forms, ASCII + currency, hinting dropped — 125,796 B of published subsets
 * becomes 77,696 B, inside the 100 KB budget.
 *
 * Each weight is split by unicode-range, so an Arabic-only page never downloads the Latin face.
 *
 * These assertions stop a regression back to an inlined blob, an unsubsetted file, a
 * third-party host, a weight the files cannot serve, or a blocking font-display.
 */
const WEIGHTS = ['400', '700'] as const;
const HASH = {
  arabic: { '400': '85749831', '700': 'a484245e' },
  latin: { '400': '34a84fc4', '700': '18f8f7a4' },
} as const;
const CSS = readFileSync('src/app/globals.css', 'utf8');
const LAYOUT = readFileSync('src/app/layout.tsx', 'utf8');

const file = (range: 'arabic' | 'latin', w: (typeof WEIGHTS)[number]) =>
  `public/fonts/plex-${range}-${w}-${HASH[range][w]}.woff2`;

describe('typeface payload', () => {
  it('ships exactly one file per shipped weight per unicode range', () => {
    for (const w of WEIGHTS) {
      for (const range of ['arabic', 'latin'] as const) {
        expect(existsSync(file(range, w)), file(range, w)).toBe(true);
      }
    }
  });

  it('keeps the whole set under the 100KB budget', () => {
    const total = WEIGHTS.flatMap((w) => [file('arabic', w), file('latin', w)]).reduce(
      (sum, f) => sum + statSync(f).size,
      0
    );
    // 77,696 bytes measured: 27,864 + 27,896 (Arabic) + 10,900 + 11,036 (Latin).
    expect(total).toBeLessThan(100_000);
  });

  it('preloads only the Arabic Regular face, because the LCP element is a heading', () => {
    expect(LAYOUT).toMatch(/rel="preload"[\s\S]{0,160}plex-arabic-400-[0-9a-f]{8}\.woff2/);
    expect(LAYOUT).toMatch(/as="font"/);
    // A second preload would compete with the LCP face for the same critical window.
    expect(LAYOUT.match(/rel="preload"/g)?.length).toBe(1);
  });

  it('declares exactly the two shipped weights, never a face that is not there', () => {
    // The failure this guards is the mirror image: instancing files to 400/700 while the UI
    // keeps asking for 600, so the call sites silently render bold. Plex is static here, so
    // every @font-face must name a weight that exists on disk — and only those.
    const faces = CSS.match(/@font-face \{[^}]*\}/g) ?? [];
    expect(faces.length).toBe(4);
    for (const face of faces) {
      const weight = face.match(/font-weight:\s*(\d+)/)?.[1];
      expect(WEIGHTS as readonly string[], face.slice(0, 60)).toContain(weight);
    }
  });

  it('lets first paint win: font-display optional on every face, never a late swap', () => {
    const faces = CSS.match(/@font-face \{[^}]*\}/g) ?? [];
    for (const face of faces) expect(face).toContain('font-display: optional');
  });

  it('never inlines font data and never fetches from a third-party host', () => {
    expect(CSS).not.toContain('data:font');
    expect(CSS).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    expect(CSS).toContain('url("/fonts/plex-arabic-400-85749831.woff2")');
  });

  it('ships the OFL licence next to the files, as the OFL requires', () => {
    const licence = readFileSync('public/fonts/OFL.txt', 'utf8');
    expect(licence).toMatch(/SIL OPEN FONT LICENSE/i);
    expect(licence).toMatch(/IBM/i);
  });
});
