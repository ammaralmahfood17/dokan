import { defineConfig } from '@playwright/test';

/**
 * E2E defaults to a LOCAL server, never to production. Until 2026-12-12 the
 * default was `https://dokanstore.xyz`, so a plain `npm run test:e2e` wrote to
 * the live database: it left two real projects (`e2e-pos-404502`,
 * `e2e-pos-618652`) behind and 12 Sentry errors from `@dokan.test` accounts
 * hitting the production reset-password endpoint. Writing to production is now
 * an explicit act: point E2E_BASE_URL at a prod host AND set E2E_ALLOW_PROD=1.
 */
const FALLBACK_BASE_URL = 'http://localhost:3000';
const PROD_HOSTS = /(^|\.)dokanstore\.xyz$/i;

function resolveBaseUrl(): string {
  const url = process.env.E2E_BASE_URL || FALLBACK_BASE_URL;
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error(`E2E_BASE_URL is not a valid URL: ${url}`);
  }
  if (PROD_HOSTS.test(host) && process.env.E2E_ALLOW_PROD !== '1') {
    throw new Error(
      `E2E_BASE_URL points at production (${host}). This suite creates stores, users and orders.\n` +
        `Run it against a local/preview build, or set E2E_ALLOW_PROD=1 to write to production on purpose.`
    );
  }
  return url;
}

/**
 * Tests create an isolated test store (unique slug) and clean up after
 * themselves.
 *
 * WORKERS. The default is 1 and that is deliberate, not a leftover: the public
 * routes are rate limited PER CLIENT IP, and the whole suite shares this
 * runner's single real IP. Measured against production on 2026-09-26:
 *   /api/public/order   20/min per <slug>:ip  +  30/min per ip
 *   /api/public/waiter   8/min per store      +  20/min per ip
 *   /api/public/bill     8/min per store
 * resilience alone posts ~37 to /api/public/order — more than the 30/min the
 * IP may spend — so it can throttle its own control calls and the failure
 * reads exactly like an app defect (seen twice: R5 and R8 seeding a 429).
 *
 * Raising E2E_WORKERS is therefore safe ONLY for a run that excludes the
 * budget-hungry specs, and they are budget-hungry per FILE, not per test:
 *   E2E_WORKERS=3 npx playwright test --grep-invert 'resilience|kitchen-ops'
 * A Vercel deployment cannot be given a different client IP — the platform
 * overwrites x-forwarded-for (verified: every rate_limits row after a spoofed
 * run was the runner's real IP), so IP-based isolation is not an option and
 * per-file budgeting is the only lever that does not touch production.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: 0,
  workers: Number(process.env.E2E_WORKERS || 1),
  reporter: [['list']],
  use: {
    baseURL: resolveBaseUrl(),
    viewport: { width: 390, height: 844 },
    locale: 'ar-BH',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // The functional suite stays on the single phone viewport (see the WORKERS
    // note above: it writes to production, so it is budgeted per file).
    // Responsive assertions live in their own project — mixing 6 viewports into
    // this one would multiply every fixture-creating spec by six.
    {
      name: 'chrome',
      testIgnore: /(^|\/)(responsive|authed-responsive|ios)\.spec\.ts$/,
      use: { browserName: 'chromium', channel: process.env.PW_CHANNEL || 'chrome' },
    },
    {
      name: 'responsive',
      testMatch: /(^|\/)responsive\.spec\.ts$/,
      use: { browserName: 'chromium', channel: process.env.PW_CHANNEL || 'chrome' },
    },
    // Wave 6. The merchant matrix creates ONE fixture merchant per run and then
    // loads 8 screens at 5 widths — a write against the target database, so it
    // is opt-in (`npm run test:authed`) and never part of the default suite a
    // developer runs casually. Without the flag this project does not exist and
    // the file is simply not collected.
    ...(process.env.E2E_AUTHED_MATRIX === '1'
      ? [
          {
            name: 'authed-responsive',
            testMatch: /(^|\/)authed-responsive\.spec\.ts$/,
            use: { browserName: 'chromium' as const, channel: process.env.PW_CHANNEL || 'chrome' },
          },
        ]
      : []),
    // Wave 6. WebKit is a SEPARATE opt-in project: the browser is not installed
    // by `npx playwright install chromium`, so making it default would break the
    // full suite on any machine that only ever needed Chromium. Nightly CI and
    // `npm run test:webkit` install/use it deliberately.
    ...(process.env.E2E_WEBKIT === '1'
      ? [{ name: 'webkit', testMatch: /(^|\/)ios\.spec\.ts$/, use: { browserName: 'webkit' as const } }]
      : []),
  ],
});
