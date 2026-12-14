/**
 * ONE resolver for the e2e target — the base URL AND the database behind it.
 *
 * WHY this file exists (2026-12-14 review). `playwright.config.ts` grew a guard
 * that refused a production `baseURL`, but the specs never used its value: most
 * of them import `E2E_BASE_URL` from `./helpers`, which defaulted to
 * `https://dokanstore.xyz` on its own. So a plain `npm run test:e2e` navigated
 * pages on localhost and POSTed real orders to production. Two resolvers, one of
 * them unguarded, is the whole bug — config and helpers must read the target
 * from one place.
 *
 * The database is the second half of the same leak. Fixtures seed users,
 * projects and orders through the service_role client, which points at whatever
 * `.env.local` says. A localhost build with the production Supabase URL in that
 * file writes straight into the live merchant's database, which is exactly what
 * the 2026-12-12 incident left behind (`e2e-pos-*`). A test run may write only
 * to a local database, a CI placeholder, or an explicit opt-in.
 *
 * Kept free of Playwright imports so it can be unit-tested by vitest.
 */

export const FALLBACK_BASE_URL = 'http://localhost:3000';

/** Production hosts: a test run must never write to them by accident. */
const PROD_HOSTS = /(^|\.)dokanstore\.xyz$/i;

/** CI writes `https://ci-supabase.invalid` only to load the modules. Not a target. */
const PLACEHOLDER_HOSTS = /\.invalid$/i;

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/**
 * The target the suite writes to. Defaults to a local build; pointing it at
 * production is an explicit act (E2E_BASE_URL + E2E_ALLOW_PROD=1).
 */
export function resolveBaseUrl(): string {
  const url = process.env.E2E_BASE_URL || FALLBACK_BASE_URL;
  const host = hostOf(url);
  if (!host) throw new Error(`E2E_BASE_URL is not a valid URL: ${url}`);
  if (PROD_HOSTS.test(host) && process.env.E2E_ALLOW_PROD !== '1') {
    throw new Error(
      `E2E_BASE_URL points at production (${host}). This suite creates stores, users and orders.\n` +
        `Run it against a local/preview build, or set E2E_ALLOW_PROD=1 to write to production on purpose.`
    );
  }
  return url.replace(/\/+$/, '');
}

export const E2E_BASE_URL: string = resolveBaseUrl();
export const E2E_HOST: string = hostOf(E2E_BASE_URL);
export const IS_PROD_TARGET: boolean = PROD_HOSTS.test(E2E_HOST);

export function isLocalDatabase(dbUrl: string): boolean {
  const host = hostOf(dbUrl);
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '[::1]' ||
    host === '::1'
  );
}

/**
 * Refuses to hand a service_role client to a suite that is about to write into a
 * remote database without saying so. Throws at import time, which is the point:
 * a misconfigured run must fail before the first fixture, not after it has
 * already created a store in production.
 */
export function assertWritableDatabase(dbUrl: string): void {
  if (isLocalDatabase(dbUrl)) return;
  if (PLACEHOLDER_HOSTS.test(hostOf(dbUrl))) return;
  if (process.env.E2E_ALLOW_PROD === '1' || process.env.E2E_ALLOW_PROD_DB === '1') return;

  throw new Error(
    `The e2e fixtures write to a REMOTE database (${hostOf(dbUrl)}) with the service_role key.\n` +
      `That is the production database unless you say otherwise.\n` +
      `  • run against a local stack:  supabase start   (then keep NEXT_PUBLIC_SUPABASE_URL on localhost)\n` +
      `  • or opt in deliberately:     E2E_ALLOW_PROD_DB=1 (or E2E_ALLOW_PROD=1 for a full prod run)`
  );
}
