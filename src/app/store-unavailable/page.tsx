import type { Metadata } from 'next';
import Link from 'next/link';
import { Ban } from 'lucide-react';

export const metadata: Metadata = {
  title: 'المتجر غير متاح',
  // Utility screen: never index, and stop inheriting the homepage canonical.
  robots: { index: false, follow: false },
  alternates: { canonical: '/store-unavailable' },
};

/** F-18: rendered per request so the proxy's CSP nonce reaches this page. */
export const dynamic = 'force-dynamic';

/** Shown when a staff member's project has been archived (soft-deleted). */
export default function StoreUnavailablePage() {
  return (
    /* <main>: these two routes render outside every shell, and a page with no main
       landmark fails landmark-one-main (axe, moderate) on the exact screen a blocked
       merchant sees. */
    <main className="storefront flex min-h-dvh items-center justify-center bg-[var(--color-bg)] p-4">
      <div className="w-full max-w-sm rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--color-danger-tint)] text-[var(--color-danger)]">
          <Ban className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="text-lg font-bold text-[var(--color-text)]">المتجر غير متاح</h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--color-text-secondary)]">
          هذا المتجر أُغلق من إدارة دكان. تواصل مع فريق الدعم إذا كان هذا خطأ.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-primary-hover)]"
        >
          العودة للرئيسية
        </Link>
      </div>
    </main>
  );
}
