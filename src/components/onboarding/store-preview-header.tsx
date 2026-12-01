'use client';

import { resolveLegibleFill } from '@/lib/contrast';

/**
 * The onboarding preview paints the merchant's RAW brand colour under white text. That is only
 * legible for dark brands: an existing tenant picks #F4A4C0, where white measures 1.92:1 (audit
 * X-12, the same pair the storefront hero already resolves). Resolving the pair here means the
 * preview cannot promise a header the live menu will not render.
 *
 * Extracted from `onboarding/page.tsx` so the pair is rendered in a test and measured, instead of
 * being asserted by reading the source.
 */
export function StorePreviewHeader({ name, color }: { name: string; color: string }) {
  const brand = resolveLegibleFill(color);

  return (
    <div
      className="flex items-center gap-2 px-4 py-3"
      style={{ background: brand.fill, color: brand.ink }}
    >
      <div
        className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-sm font-bold"
        style={{ background: brand.inkSoft }}
      >
        {name.trim().slice(0, 1)}
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-bold">{name.trim() || 'اسم المتجر'}</p>
        <p className="text-caption" style={{ color: brand.inkMuted }}>
          طاولة 1
        </p>
      </div>
    </div>
  );
}
