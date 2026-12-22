import { NextResponse, type NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';
import { buildCsp, buildStaticCsp, isNoncePath, siteIsHttps } from '@/lib/csp';

/**
 * Next.js 16 proxy (replaces middleware.ts).
 *
 * Two jobs:
 *  1. Refresh the Supabase session and apply the UX-level route gates
 *     (`updateSession`) — only on the routes that need it.
 *  2. Emit the Content-Security-Policy. Every page that can render gets a fresh nonce;
 *     the cached customer menu (F-18, restored 2026-12-21 — it is `force-static` so the CDN
 *     serves every QR scan) and the static 404 shell keep the inline-script policy instead:
 *     a nonce cannot be attached to HTML built once.
 *
 * The nonce must be on the REQUEST header: that is how Next learns to stamp
 * `nonce="…"` onto its own script tags during server rendering.
 *
 * The table's scan token: new QR links carry it in the fragment (`#k=`); old printed sheets
 * still carry `?k=` and the redirect below moves it into the fragment, so the token never
 * reaches the render, logs or the Flight payload. (This was introduced when the menu rendered
 * per request with a nonce, F-7 2026-12-08; the menu is `force-static` again, but the redirect
 * stays so the token never travels upstream either way.) The client reads both.
 */

/** Routes whose cookies/session the SSR client refreshes. */
const SESSION_ROUTE_PREFIXES = [
  '/dashboard',
  '/onboarding',
  '/login',
  '/register',
  '/reset-password',
  '/api/pos',
  // H1 (audit 2026-11-30): the super-admin pages are Server Components that call
  // supabase.auth.getUser(); without this prefix the rotated refresh token was dropped
  // (cookies.setAll is a no-op there), so the admin was signed out or the next navigation
  // reused a stale refresh token and the session was revoked.
  '/super-admin',
] as const;

function needsSession(pathname: string): boolean {
  return SESSION_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

/** 128 bits, base64 — the CSP nonce source token. */
function mintNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith('/api');
  const env = { dev: process.env.NODE_ENV !== 'production', https: siteIsHttps() };

  // Old printed sheets: `/slug/menu/table-1?k=<token>` → 307 to `#k=<token>`.
  // The fragment is never sent upstream, so the dynamic render (and the Flight payload, which
  // echoes the request URL since F-7) cannot carry the table token into the HTML.
  const scanToken = request.nextUrl.searchParams.get('k');
  if (scanToken && /^\/[^/]+\/menu\/[^/]+\/?$/.test(pathname)) {
    const target = request.nextUrl.clone();
    target.searchParams.delete('k');
    target.hash = `k=${scanToken}`;
    return NextResponse.redirect(target, 307);
  }

  // API responses are JSON — a CSP scope there is noise.
  const nonce = !isApi && isNoncePath(pathname) ? mintNonce() : null;
  const csp = isApi ? null : nonce ? buildCsp({ nonce, ...env }) : buildStaticCsp(env);

  if (nonce && csp) {
    request.headers.set('x-nonce', nonce);
    request.headers.set('Content-Security-Policy', csp);
  }

  const response = needsSession(pathname)
    ? await updateSession(request)
    : NextResponse.next({ request });

  if (csp) response.headers.set('Content-Security-Policy', csp);

  return response;
}

export const config = {
  // Everything that can return HTML. Assets, the manifest and the generated
  // robots/sitemap files are excluded — they are not documents, and running the
  // proxy on them only adds edge work.
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|css|js|map|woff2?|ttf|otf|txt|xml|webmanifest)$).*)',
  ],
};
