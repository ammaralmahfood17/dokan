import type { Metadata } from 'next';

/**
 * Metadata for the sign-in route.
 *
 * WHY A LAYOUT (frontend audit F-6/F-8, 2026-10-16): `page.tsx` is a client component
 * (`'use client'` — it owns the form state), and Next forbids exporting `metadata` from one. So
 * /login inherited the ROOT layout's title — measured live: five routes all served
 * «دكان — منصة إدارة المطاعم» while `/login`'s canonical pointed at the homepage, i.e. every auth
 * page told Google it was a duplicate of the landing page.
 *
 * The landmark finding (axe: `landmark-one-main` + `region` x3-7) is now fixed INSIDE the pages
 * by `AuthShell`, which renders the <main> every auth screen sits in. This layout therefore must
 * NOT add its own <main>: a second one nested inside the shell is an invalid landmark tree.
 */
/** F-18: rendered per request so the proxy's CSP nonce reaches this client page. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'تسجيل الدخول',
  description: 'سجّل الدخول إلى لوحة تحكم دكان لإدارة طلبات مطعمك ومقهاك.',
  alternates: { canonical: '/login' },
  robots: { index: true, follow: true },
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
