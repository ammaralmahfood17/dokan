import { NextResponse, type NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';
import { buildCsp, buildStaticCsp, isNoncePath, siteIsHttps } from '@/lib/csp';

/**
 * Next.js 16 proxy (replaces middleware.ts).
 *
 * Two jobs:
 *  1. Refresh the Supabase session and apply the UX-level route gates
 *     (`updateSession`) — only on the routes that need it.
 *  2. Emit the Content-Security-Policy. Pages that render per request get a fresh
 *     nonce; the cached menu and the 404 shell get the static policy (a nonce cannot
 *     be attached to HTML built once).
 *
 * The nonce must be on the REQUEST header: that is how Next learns to stamp
 * `nonce="…"` onto its own script tags during server rendering.
 *
 * The table's scan token is not handled here: new QR links carry it in the
 * fragment (`#k=`) and old sheets' `?k=` never reaches the render because the
 * menu route is `force-static` (it ignores the query). The client reads both.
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
