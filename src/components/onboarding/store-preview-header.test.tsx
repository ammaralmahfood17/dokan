import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { contrastRatio } from '@/lib/contrast';
import { StorePreviewHeader } from './store-preview-header';

/**
 * Audit X-12: the onboarding preview painted `text-white` (and `text-white/80`) on the merchant's
 * free-choice brand colour. White on the tenant that already exists (#F4A4C0) is 1.92:1, so the
 * screen where the merchant decides their colour was the least legible one in the product.
 *
 * The assertions below measure the RENDERED pair, not the intent: they read the inline colours out
 * of the markup and run them through the same contrast maths the rest of the app uses.
 */
const fill = (html: string) => html.match(/background:\s*(#[0-9A-Fa-f]{6})/)?.[1];
const inks = (html: string) => [...html.matchAll(/color:\s*(#[0-9A-Fa-f]{6})/g)].map((m) => m[1]);

describe('StorePreviewHeader — the preview never promises an illegible header', () => {
  for (const color of ['#7047EB', '#F4A4C0', '#FFFFFF', '#FFD400', '#111827']) {
    it(`keeps every ink at 4.5:1 on ${color}`, () => {
      const html = renderToStaticMarkup(<StorePreviewHeader name="دكان" color={color} />);
      const bg = fill(html);
      const ink = inks(html);

      expect(bg, 'the fill must be an explicit colour').toBeTruthy();
      expect(ink.length, 'the header and its secondary line both carry an ink').toBeGreaterThanOrEqual(2);
      for (const fg of ink) {
        expect(
          contrastRatio(fg, bg!),
          `${fg} on ${bg} — the preview would ship this pair`
        ).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  it('leaves the default brand exactly as it was: white on violet', () => {
    const html = renderToStaticMarkup(<StorePreviewHeader name="دكان" color="#7047EB" />);
    expect(fill(html)).toBe('#7047EB');
    expect(inks(html)[0]).toBe('#FFFFFF');
  });

  it('flips the ink for the light tenant colour that already exists', () => {
    const html = renderToStaticMarkup(<StorePreviewHeader name="دكان" color="#F4A4C0" />);
    // v3.1: the platform's dark ink is the Salla teal (9.49:1 on white), not near-black.
    expect(inks(html)[0]).toBe('#004d5b');
  });
});
