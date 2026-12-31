import type { Metadata } from 'next';

/**
 * F-18: the page is a client component, and route segment config must live in a server file.
 * `force-dynamic` here makes the route render per request, so the proxy's CSP nonce is applied.
 */
export const dynamic = 'force-dynamic';

// Client page → the title/noindex live here (route segment metadata must be server-side).
export const metadata: Metadata = {
  title: 'تعيين كلمة المرور',
  robots: { index: false, follow: false },
  alternates: { canonical: '/update-password' },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
