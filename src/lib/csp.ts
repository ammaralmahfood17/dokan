/**
 * The Content-Security-Policy, in one place.
 *
 * Almost every page renders per request (root layout sets `dynamic = 'force-dynamic'`), so
 * `src/proxy.ts` can mint a nonce, put the policy on the REQUEST header (that is how Next
 * learns to stamp `nonce="…"` onto its own script tags) and on the RESPONSE header.
 *
 * Header values are built here so the proxy and the tests read the same string.
 */

const MENU_PATH = /^\/[^/]+\/menu\/[^/]+\/?$/;
const STORE_PATH = /^\/[^/]+\/?$/;
/** Customer screens below the store: pickup and order status. */
const CUSTOMER_PREFIX = /^\/[^/]+\/(pickup|order)(\/|$)/;

/** Pages that must render per request for the nonce (they carry `dynamic = 'force-dynamic'`). */
const DYNAMIC_EXACT = new Set([
  '/login',
  '/register',
  '/reset-password',
  '/update-password',
  '/onboarding',
  '/terms',
  '/privacy',
  '/store-unavailable',
  '/subscription-expired',
]);
const DYNAMIC_PREFIXES = ['/dashboard', '/super-admin'];

/**
 * Which paths get the NONCE policy. Every real page does, with three exceptions: the cached
 * customer menu (F-18, restored 2026-12-21 for Fluid Active CPU — the CDN serves it, so there is
 * no per-request nonce to stamp), the landing page and the tenant storefront (both prerendered
 * for the same reason), and an unmatched path, which Next answers with the static `_not-found`
 * shell (HTML built once). All four get buildStaticCsp().
 */
export function isNoncePath(pathname: string): boolean {
  if (pathname.startsWith('/api')) return false;
  if (MENU_PATH.test(pathname)) return false;
  if (pathname === '/') return false;
  if (CUSTOMER_PREFIX.test(pathname)) return true;
  if (DYNAMIC_EXACT.has(pathname)) return true;
  if (DYNAMIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return true;
  return false;
}

export interface CspOptions {
  /** The per-request nonce. Required: a policy without one would have to allow inline scripts. */
  nonce: string;
  /** Dev bundler needs `'unsafe-eval'` for eval sourcemaps; production does not. */
  dev?: boolean;
  /** `upgrade-insecure-requests` only when the app is really served over https. */
  https?: boolean;
}

/**
 * The Supabase origin as the browser sees it. The CSP used to allow every
 * `*.supabase.co` host while next.config.ts deliberately pinned remotePatterns to
 * this project's host — the wildcard defeated that pinning (a script injection
 * could exfiltrate to any Supabase project). Falls back to the wildcard only when
 * the URL is missing/unparseable, so a misconfigured env cannot break the app.
 */
function supabaseOrigins(): string {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  try {
    const host = raw ? new URL(raw).host : '';
    if (host) return `https://${host} wss://${host}`;
  } catch {
    // fall through
  }
  return 'https://*.supabase.co wss://*.supabase.co';
}

/** Shared directives; only `script-src` differs between the two policies. */
function assemble(scriptSrc: string, https: boolean): string {
  const supabase = supabaseOrigins();
  return [
    "default-src 'self'",
    scriptSrc,
    // React style props are inline by design; the audit item was script-src.
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data: ${supabase}`,
    // Blob media is REQUIRED: the keeper's silent WAV and its ring are generated in
    // the page (`keeper-wav.ts`), and `default-src 'self'` does NOT cover `blob:`
    // in Chromium — measured: the element's own `play()` rejected with
    // NotSupportedError and the keeper silently never existed (2027-01-01).
    "media-src 'self' blob:",
    // The Sentry DSN host is region-scoped (…ingest.us.sentry.io), so the
    // wildcard must be *.sentry.io, not *.ingest.sentry.io.
    `connect-src 'self' ${supabase} https://*.sentry.io https://challenges.cloudflare.com`,
    // data: is REQUIRED: the خط ثمانية faces ship inside the stylesheet as data: URIs.
    "font-src 'self' data:",
    "object-src 'none'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    'frame-src https://challenges.cloudflare.com',
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(https ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

/** Sentry + Turnstile origins stay listed for CSP2 browsers (`strict-dynamic` hides them in CSP3). */
const THIRD_PARTY = 'https://*.sentry.io https://challenges.cloudflare.com';

export function buildCsp({ nonce, dev = false, https = true }: CspOptions): string {
  if (!nonce) {
    throw new Error('CSP requires a nonce — without one script-src would need unsafe-inline');
  }
  const evalSource = dev ? " 'unsafe-eval'" : '';
  return assemble(
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${evalSource} ${THIRD_PARTY}`,
    https
  );
}

/**
 * The static policy — the cached customer menu (F-18) and the 404 shell. Named separately so the
 * places that allow inline scripts are explicit, never a fallback branch of buildCsp().
 */
export function buildStaticCsp({ dev = false, https = true }: Omit<CspOptions, 'nonce'> = {}): string {
  const evalSource = dev ? " 'unsafe-eval'" : '';
  return assemble(`script-src 'self' 'unsafe-inline'${evalSource} ${THIRD_PARTY}`, https);
}

/** Same rule next.config.ts used: https only when the site URL really is https. */
export function siteIsHttps(): boolean {
  return (process.env.NEXT_PUBLIC_SITE_URL || '').startsWith('https://');
}
