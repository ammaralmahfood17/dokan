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

/** Every JSON body in this app fits in 64 KB; see lib/api/body-cap. */
const MAX_BODY_BYTES = 64_000;

/**
 * Public-read budget (audit 2026-12-27): `anon` holds table-level SELECT on `projects`,
 * `products` and `tables`, so every shop's catalogue — and its exact remaining portions — can be
 * enumerated by walking slugs. Narrowing that properly means a scoped view, and the menu's
 * «آخر 3 حصص» label reads the real count, so it cannot be done without changing that feature.
 * The cheap half that breaks nothing: a per-IP budget on the anonymous read paths. A customer
 * scanning a QR makes a handful of requests; a scraper walking the catalogue makes thousands.
 */
const ANON_WINDOW_MS = 60_000;
const ANON_READ_BUDGET = 300;
const anonHits = new Map<string, { count: number; resetAt: number }>();

/** Count one read for `ip`; true when it is over budget. Exported for the unit test. */
export function anonOverBudget(
  ip: string,
  now: number = Date.now(),
  budget: number = ANON_READ_BUDGET
): boolean {
  const entry = anonHits.get(ip);
  if (!entry || entry.resetAt <= now) {
    // A scraper rotating addresses must not turn this map into a leak of its own.
    if (anonHits.size > 5_000) anonHits.clear();
    anonHits.set(ip, { count: 1, resetAt: now + ANON_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > budget;
}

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

/** The anonymous, publicly reachable read surface. */
function isPublicRead(pathname: string): boolean {
  return pathname.startsWith('/api/public/') || /^\/[^/]+\/menu(\/|$)/.test(pathname);
}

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

/**
 * Storefronts the owner has switched off (2026-12-22). A QR scan must reveal NOTHING — not the
 * menu, not the "closed" banner, not a table name. Answered here rather than in the page because
 * the menu route is `force-static`: a page-level refusal would be rendered once and cached, and
 * `notFound()` is swallowed inside a forced-static route.
 *
 * POS and dashboards are unaffected by design — they live under /api and /dashboard, not under
 * the storefront slug, so the counter keeps ringing orders while the printed QRs are dead.
 */
// Empty right now — the owner lifted the block. Add a slug here and redeploy to kill a store's QRs.
const CLOSED_STOREFRONTS = new Set<string>([]);

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Dead QR: a closed storefront answers 404 with an empty body, before any CSP, session refresh
  // or redirect work — there is nothing to render and nothing to leak.
  const storefront = pathname.split('/')[1];
  if (storefront && CLOSED_STOREFRONTS.has(storefront)) {
    return new NextResponse(null, { status: 404, headers: { 'cache-control': 'no-store' } });
  }

  const isApi = pathname.startsWith('/api');
  const env = { dev: process.env.NODE_ENV !== 'production', https: siteIsHttps() };

  // Anonymous read budget (see anonOverBudget). Only the public surface: the QR menu and
  // /api/public. Signed-in pages and the POS are never throttled here.
  if ((request.method === 'GET' || request.method === 'HEAD') && isPublicRead(pathname)) {
    const ip =
      request.headers.get('cf-connecting-ip')?.trim() ||
      request.headers.get('true-client-ip')?.trim() ||
      request.headers.get('x-forwarded-for')?.split(',').pop()?.trim() ||
      'unknown';
    if (anonOverBudget(ip)) {
      return new NextResponse(null, {
        status: 429,
        headers: { 'retry-after': '60', 'cache-control': 'no-store' },
      });
    }
  }

  // Body cap for API writes (audit 2026-12-27, "medium"): `tooLargeBody` trusts a
  // Content-Length header, and a chunked request simply does not send one — so the check passed
  // and the whole body was buffered by `request.json()` before any route saw it. Every endpoint
  // here takes small JSON, so a mutation without a declared length, or with one over the cap, is
  // refused before it is read. GET/HEAD/OPTIONS are untouched.
  if (isApi && (request.method === 'POST' || request.method === 'PUT' || request.method === 'PATCH')) {
    const declared = request.headers.get('content-length');
    if (declared === null || Number(declared) > MAX_BODY_BYTES) {
      return NextResponse.json({ error: 'الطلب كبير' }, { status: 413 });
    }
  }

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
