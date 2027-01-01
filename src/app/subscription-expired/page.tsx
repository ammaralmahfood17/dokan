import type { Metadata } from 'next';
import Link from 'next/link';
import { CalendarX } from 'lucide-react';
import { RENEW_WHATSAPP_URL, SUPPORT_WHATSAPP_URL } from '@/lib/support';

export const metadata: Metadata = {
  title: 'انتهى الاشتراك',
  robots: { index: false, follow: false },
  alternates: { canonical: '/subscription-expired' },
};

/** F-18: rendered per request so the proxy's CSP nonce reaches this page. */
export const dynamic = 'force-dynamic';

export default function SubscriptionExpiredPage() {
  return (
    /* <main>: these two routes render outside every shell, and a page with no main
       landmark fails landmark-one-main (axe, moderate) on the exact screen a blocked
       merchant sees. */
    <main className="storefront flex min-h-dvh items-center justify-center bg-[var(--color-bg)] p-4">
      <div className="w-full max-w-sm rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--color-danger-tint)] text-[var(--color-danger)]">
          <CalendarX className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="text-lg font-bold text-[var(--color-text)]">انتهى الاشتراك</h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--color-text-secondary)]">
          اشتراك هذا المتجر انتهى. جدّده وأعد الوصول إلى لوحة التحكم والطلبات — أو تواصل معنا
          ونحن نساعدك في الخطوة.
        </p>
        <a
          href={RENEW_WHATSAPP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-primary-hover)]"
        >
          جدّد الاشتراك
        </a>
        <a
          href={SUPPORT_WHATSAPP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex min-h-12 w-full items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border-strong)] px-4 py-2.5 text-sm font-semibold text-[var(--color-text)]"
        >
          تواصل مع الدعم
        </a>
        <Link
          href="/"
          className="mt-3 inline-block text-caption font-semibold text-[var(--color-text-secondary)] underline-offset-4 hover:underline"
        >
          العودة للرئيسية
        </Link>
      </div>
    </main>
  );
}
