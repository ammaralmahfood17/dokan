import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The font payload is the single largest asset on every page, and it is the reason the
 * LCP element repaints late (docs/performance.md). These are byte guards, not style
 * preferences: 158KB was the pre-subset state, 81KB is the shipped subset, 90KB is the
 * ceiling that fails a rebuild which forgets the subsetting step.
 */
const css = readFileSync('public/thmanyah.css', 'utf8');

function inlinedBytes(source: string): number {
  return [...source.matchAll(/base64,([A-Za-z0-9+/=]+)/g)].reduce(
    (total, match) => total + Buffer.from(match[1], 'base64').length,
    0,
  );
}

describe('thmanyah font payload', () => {
  it('stays under the 90KB byte ceiling', () => {
    expect(inlinedBytes(css)).toBeLessThan(90_000);
  });

  it('ships exactly the two weights the design system uses', () => {
    expect([...css.matchAll(/font-weight:\s*([\d ]+);/g)].map((m) => m[1].trim())).toEqual([
      '400 600',
      '700 800',
    ]);
  });

  it('never turns the embedding into a font file at a URL', () => {
    // The licence permits the faces only inside the compiled product.
    expect(css).not.toMatch(/url\(\s*['"]?\/[^)]*\.(woff2?|ttf|otf)/);
    expect(css).toMatch(/data:font\/woff2;base64,/);
  });

  it('keeps the licence notice and records the subset', () => {
    expect(css).toContain('شركة ثمانية');
    expect(css).toContain('Subset 2026-10-26');
  });
});
