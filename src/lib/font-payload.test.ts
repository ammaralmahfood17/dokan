import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Two families, both SIL OFL 1.1, self-hosted as per-script variable subsets:
 *   · IBM Plex Sans Arabic — body copy, UI, prices
 *   · Alexandria — display: headings, brand word, order numbers, KPI figures
 */
const FILES = ['ibm-plex-sans-arabic-arabic-400', 'ibm-plex-sans-arabic-arabic-600',
  'ibm-plex-sans-arabic-latin-400', 'ibm-plex-sans-arabic-latin-600',
  'alexandria-arabic', 'alexandria-latin'].map((n) => `public/fonts/${n}.woff2`);
const CSS = readFileSync('src/app/globals.css', 'utf8');
const LAYOUT = readFileSync('src/app/layout.tsx', 'utf8');

describe('typeface payload', () => {
  it('ships six subset files under a 200KB total', () => {
    for (const f of FILES) expect(existsSync(f)).toBe(true);
    expect(FILES.reduce((n, f) => n + statSync(f).size, 0)).toBeLessThan(200_000);
  });

  it('preloads the Arabic body face and the Arabic display face', () => {
    // React's resource API (preload), not <link rel="preload"> in <head>: on the prerendered
    // routes the head links were emitted twice — once in the static shell, again at the end of
    // the stream on re-render (see layout.tsx). preload() dedupes by href.
    expect(LAYOUT).toMatch(/preload\(\s*'\/fonts\/ibm-plex-sans-arabic-arabic-400\.woff2'[\s\S]{0,60}as:\s*'font'/);
    expect(LAYOUT).toMatch(/preload\(\s*'\/fonts\/alexandria-arabic\.woff2'[\s\S]{0,60}as:\s*'font'/);
    expect(LAYOUT).toMatch(/type:\s*'font\/woff2'/);
  });

  it('covers every weight from 100 to 900 for both families', () => {
    for (const range of ['100 500', '600 900']) expect(CSS).toContain(`font-weight: ${range}`);
    expect(CSS).toContain('font-weight: 100 900');
  });

  it('applies Alexandria as the display role and IBM Plex as body', () => {
    expect(CSS).toMatch(/--font-display:\s*"Alexandria"/);
    expect(CSS).toMatch(/--font-sans:\s*"IBM Plex Sans Arabic"/);
  });

  it('lets first paint win: font-display optional on every face, never a late swap', () => {
    const faces = CSS.match(/@font-face \{[^}]*\}/g) ?? [];
    expect(faces.length).toBe(6);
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
