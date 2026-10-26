import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The typeface is Noto Sans Arabic (SIL OFL 1.1) since 2026-10-26, replacing the Thmanyah
 * faces whose licence forbade subsetting AND hosting.
 *
 * It ships as ONE VARIABLE file per unicode-range, not as instanced weights: the codebase
 * sets font-semibold 143 times and font-medium 8 times, and instancing to 400/700 made every
 * one of those render bold. Three instances cost ~87KB — no saving against this 91.9KB pair —
 * so the weight axis stays and the design system keeps meaning what it says.
 *
 * These assertions stop a regression back to an inlined blob, an unsubsetted file, a
 * third-party host, a weight the files cannot serve, or a blocking font-display.
 */
const ARABIC = 'public/fonts/noto-sans-arabic-arabic-30c151ad.woff2';
const LATIN = 'public/fonts/noto-sans-arabic-latin-61a766a2.woff2';
const CSS = readFileSync('src/app/globals.css', 'utf8');
const LAYOUT = readFileSync('src/app/layout.tsx', 'utf8');

describe('typeface payload', () => {
  it('ships two subset files under a 100KB total', () => {
    expect(existsSync(ARABIC)).toBe(true);
    expect(existsSync(LATIN)).toBe(true);
    expect(statSync(ARABIC).size + statSync(LATIN).size).toBeLessThan(100_000); // 91,976
  });

  it('preloads the Arabic range, because the LCP element is a heading', () => {
    expect(LAYOUT).toMatch(/rel="preload"[\s\S]{0,160}noto-sans-arabic-arabic-[0-9a-f]{8}\.woff2/);
    expect(LAYOUT).toMatch(/as="font"/);
  });

  it('declares the full weight axis, so no class resolves to a face that is not there', () => {
    // The failure this guards: instancing the files to 400/700 while the UI keeps setting
    // font-semibold, so 143 call sites silently render bold. A range declaration is the
    // contract that every weight the CSS asks for exists.
    const faces = CSS.match(/@font-face \{[^}]*\}/g) ?? [];
    expect(faces.length).toBe(2);
    for (const face of faces) expect(face).toContain('font-weight: 100 900');
  });

  it('lets first paint win: font-display optional on every face, never a late swap', () => {
    const faces = CSS.match(/@font-face \{[^}]*\}/g) ?? [];
    expect(faces.length).toBe(2);
    for (const face of faces) expect(face).toContain('font-display: optional');
  });

  it('never inlines font data and never fetches from a third-party host', () => {
    expect(CSS).not.toContain('data:font');
    expect(CSS).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    expect(CSS).toContain('url("/fonts/noto-sans-arabic-arabic-30c151ad.woff2")');
  });

  it('ships the OFL licence next to the files, as the OFL requires', () => {
    expect(readFileSync('public/fonts/OFL.txt', 'utf8')).toMatch(/SIL OPEN FONT LICENSE/i);
  });
});
