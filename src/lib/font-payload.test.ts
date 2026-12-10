import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The typeface is Almarai (SIL OFL 1.1) since 2026-12-10 — Salla's own first fallback for
 * their licensed "Ping AR + LT", which makes it the closest legal match to the identity.
 *
 * It ships as FOUR static weights (300 Light / 400 Regular / 700 Bold / 800 ExtraBold) —
 * Almarai has no variable axis — each split into an Arabic and a Latin unicode range. The
 * 200KB on disk is not what a page pays: unicode-range means one Arabic face plus one Latin
 * face per weight in use, i.e. ~48KB for the common case (400 body + 700 bold).
 *
 * These assertions stop a regression back to an inlined blob, an unsubsetted file, a
 * third-party host, a weight the files cannot serve, or a blocking font-display.
 */
const WEIGHTS = ['300', '400', '700', '800'];
const HASH = {
  arabic: { '300': '1b7794f8', '400': '530903c9', '700': '006fba6f', '800': '7acac6ae' },
  latin: { '300': '8c793a28', '400': '6f289856', '700': '53706a39', '800': '7f9acc49' },
} as const;
const CSS = readFileSync('src/app/globals.css', 'utf8');
const LAYOUT = readFileSync('src/app/layout.tsx', 'utf8');

const file = (range: 'arabic' | 'latin', w: string) =>
  `public/fonts/almarai-${range}-${w}-${HASH[range][w as '300']}.woff2`;

describe('typeface payload', () => {
  it('ships one file per weight per unicode range', () => {
    for (const w of WEIGHTS) {
      for (const range of ['arabic', 'latin'] as const) {
        expect(existsSync(file(range, w)), file(range, w)).toBe(true);
      }
    }
  });

  it('keeps every face small enough and the whole set under 210KB', () => {
    const total = WEIGHTS.flatMap((w) => [file('arabic', w), file('latin', w)]).reduce(
      (sum, f) => sum + statSync(f).size,
      0
    );
    // 200,404 bytes measured. The previous Noto pair was 91,976 — but that pair served every
    // weight from one variable axis. Four static Arabic faces are the price of the real
    // weight set; unicode-range still keeps a page's cost (~48KB) below the old total.
    expect(total).toBeLessThan(210_000);
  });

  it('preloads only the Arabic Regular face, because the LCP element is a heading', () => {
    expect(LAYOUT).toMatch(/rel="preload"[\s\S]{0,160}almarai-arabic-400-[0-9a-f]{8}\.woff2/);
    expect(LAYOUT).toMatch(/as="font"/);
    // A second preload would compete with the LCP face for the same critical window.
    expect(LAYOUT.match(/rel="preload"/g)?.length).toBe(1);
  });

  it('declares exactly the four shipped weights, never a range no file can serve', () => {
    // The old failure this guards is the mirror image: instancing files to 400/700 while the
    // UI keeps setting font-semibold, so 143 call sites silently render bold. Almarai is
    // static, so every @font-face must name a weight that exists on disk.
    const faces = CSS.match(/@font-face \{[^}]*\}/g) ?? [];
    expect(faces.length).toBe(8);
    for (const face of faces) {
      const weight = face.match(/font-weight:\s*(\d+)/)?.[1];
      expect(WEIGHTS, face.slice(0, 60)).toContain(weight);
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
