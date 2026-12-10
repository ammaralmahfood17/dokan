import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The typeface is Almarai (SIL OFL 1.1) — the licensed stand-in for Salla's proprietary
 * "Ping AR + LT" until that licence is confirmed. It ships TWO weights, 400 and 700, because
 * the design system declares exactly those two: every other value is banned by the
 * font-weight rule in scripts/check-design-gates.mjs. The 300 and 800 instances that used to
 * ship were bytes no page could paint — dropping them took the payload from 200,404 B to
 * 99,444 B, inside the ORIGINAL 100 KB budget with no subsetting and no licence question.
 *
 * Each weight is split by unicode-range, so an Arabic-only page never downloads the Latin face.
 *
 * These assertions stop a regression back to an inlined blob, an unsubsetted file, a
 * third-party host, a weight the files cannot serve, or a blocking font-display.
 */
const WEIGHTS = ['400', '700'] as const;
const HASH = {
  arabic: { '400': '530903c9', '700': '006fba6f' },
  latin: { '400': '6f289856', '700': '53706a39' },
} as const;
const CSS = readFileSync('src/app/globals.css', 'utf8');
const LAYOUT = readFileSync('src/app/layout.tsx', 'utf8');

const file = (range: 'arabic' | 'latin', w: (typeof WEIGHTS)[number]) =>
  `public/fonts/almarai-${range}-${w}-${HASH[range][w]}.woff2`;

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
    // 99,444 bytes measured: 31,672 + 32,912 (Arabic) + 17,468 + 17,392 (Latin).
    expect(total).toBeLessThan(100_000);
  });

  it('preloads only the Arabic Regular face, because the LCP element is a heading', () => {
    expect(LAYOUT).toMatch(/rel="preload"[\s\S]{0,160}almarai-arabic-400-[0-9a-f]{8}\.woff2/);
    expect(LAYOUT).toMatch(/as="font"/);
    // A second preload would compete with the LCP face for the same critical window.
    expect(LAYOUT.match(/rel="preload"/g)?.length).toBe(1);
  });

  it('declares exactly the two shipped weights, never a face that is not there', () => {
    // The failure this guards is the mirror image: instancing files to 400/700 while the UI
    // keeps setting font-semibold, so 234 call sites silently render bold. Almarai is static,
    // so every @font-face must name a weight that exists on disk — and only those.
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
    expect(CSS).toContain('url("/fonts/almarai-arabic-400-530903c9.woff2")');
  });

  it('ships the OFL licence next to the files, as the OFL requires', () => {
    const licence = readFileSync('public/fonts/OFL.txt', 'utf8');
    expect(licence).toMatch(/SIL OPEN FONT LICENSE/i);
    expect(licence).toMatch(/Almarai/i);
  });
});
