import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The typeface is Noto Sans Arabic (SIL OFL 1.1) since 2026-10-26, replacing the Thmanyah
 * faces whose licence forbade subsetting AND hosting. It ships as two static instances
 * (400 body, 700 headings) in four subset files, 57,508 bytes in total — the variable font
 * was 91,976 for the same coverage.
 *
 * These assertions stop a regression back to an inlined blob, an unsubsetted file, a
 * third-party host, a weight the design system does not use, or a blocking font-display.
 */
const FILES = [
  'public/fonts/noto-sans-arabic-arabic-400-82ca8e06.woff2',
  'public/fonts/noto-sans-arabic-arabic-700-17c45cc0.woff2',
  'public/fonts/noto-sans-arabic-latin-400-648c61de.woff2',
  'public/fonts/noto-sans-arabic-latin-700-5fbbee2d.woff2',
];
const CSS = readFileSync('src/app/globals.css', 'utf8');
const LAYOUT = readFileSync('src/app/layout.tsx', 'utf8');

describe('typeface payload', () => {
  it('ships four subset files under a 70KB total', () => {
    for (const f of FILES) expect(existsSync(f), f).toBe(true);
    const total = FILES.reduce((n, f) => n + statSync(f).size, 0);
    expect(total).toBeLessThan(70_000); // 57,508 today
  });

  it('preloads the 700 Arabic face, because the LCP element is a heading', () => {
    expect(LAYOUT).toMatch(/rel="preload"[\s\S]{0,160}arabic-700-[0-9a-f]{8}\.woff2/);
    expect(LAYOUT).toMatch(/as="font"/);
  });

  it('declares only the two weights the files actually contain', () => {
    // Scope to @font-face: the stylesheet is full of utility weights (font-semibold etc.),
    // and a scan of the whole file says nothing about what the FILES ship.
    const faces = CSS.match(/@font-face \{[^}]*\}/g) ?? [];
    const weights = faces.map((f) => /font-weight:\s*(\d+);/.exec(f)?.[1]);
    expect(new Set(weights)).toEqual(new Set(['400', '700']));
  });

  it('lets first paint win: font-display optional, never a late swap', () => {
    const faces = CSS.match(/@font-face \{[^}]*\}/g) ?? [];
    expect(faces.length).toBe(4);
    for (const face of faces) expect(face).toContain('font-display: optional');
  });

  it('never inlines font data and never fetches from a third-party host', () => {
    expect(CSS).not.toContain('data:font');
    expect(CSS).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    expect(CSS).toMatch(/url\("\/fonts\/noto-sans-arabic-arabic-400-[0-9a-f]{8}\.woff2"\)/);
  });

  it('ships the OFL licence next to the files, as the OFL requires', () => {
    expect(readFileSync('public/fonts/OFL.txt', 'utf8')).toMatch(/SIL OPEN FONT LICENSE/i);
  });
});
