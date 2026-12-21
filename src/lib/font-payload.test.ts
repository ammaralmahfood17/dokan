import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * IBM Plex Sans Arabic (body, two static weights), for body and headings,
 * SIL OFL 1.1, self-hosted as per-script subsets.
 */
const FILES = ['ibm-plex-sans-arabic-arabic-400', 'ibm-plex-sans-arabic-arabic-600', 'ibm-plex-sans-arabic-latin-400',
  'ibm-plex-sans-arabic-latin-600'].map((n) => `public/fonts/${n}.woff2`);
const CSS = readFileSync('src/app/globals.css', 'utf8');
const LAYOUT = readFileSync('src/app/layout.tsx', 'utf8');

describe('typeface payload', () => {
  it('ships four subset files under a 135KB total', () => {
    for (const f of FILES) expect(existsSync(f)).toBe(true);
    expect(FILES.reduce((n, f) => n + statSync(f).size, 0)).toBeLessThan(135_000);
  });

  it('preloads the Arabic body face', () => {
    expect(LAYOUT).toMatch(/rel="preload"[\s\S]{0,160}ibm-plex-sans-arabic-arabic-400\.woff2/);
    expect(LAYOUT).toMatch(/as="font"/);
  });

  it('covers every weight from 100 to 900 for the body family', () => {
    for (const range of ['100 500', '600 900']) expect(CSS).toContain(`font-weight: ${range}`);
  });

  it('lets first paint win: font-display optional on every face, never a late swap', () => {
    const faces = CSS.match(/@font-face \{[^}]*\}/g) ?? [];
    expect(faces.length).toBe(4);
    for (const face of faces) expect(face).toContain('font-display: optional');
  });

  it('never inlines font data and never fetches from a third-party host', () => {
    expect(CSS).not.toContain('data:font');
    expect(CSS).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    expect(CSS).toContain('url("/fonts/ibm-plex-sans-arabic-arabic-400.woff2")');
  });

  it('ships the OFL licence next to the files, as the OFL requires', () => {
    expect(readFileSync('public/fonts/OFL.txt', 'utf8')).toMatch(/SIL OPEN FONT LICENSE/i);
  });
});
