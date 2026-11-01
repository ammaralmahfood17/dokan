import type { Metadata } from 'next';

/**
 * Metadata for the signup route — see src/app/login/layout.tsx for why this is a layout
 * (the page is a client component). The <main> landmark that audit F-6/F-8 asked for now comes
 * from `AuthShell` inside every state of the page, so the layout must not add a second one.
 */
/** F-18: rendered per request so the proxy's CSP nonce reaches this client page. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'إنشاء حساب',
  description: 'أنشئ متجرك على دكان: قائمة QR، طلبات لحظية، شاشة مطبخ ونقطة بيع — 14 يوم مجاناً.',
  alternates: { canonical: '/register' },
  robots: { index: true, follow: true },
};

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return children;
}
