/**
 * Next.js client instrumentation — registers Sentry in the BROWSER.
 *
 * Why this file exists (added 2026-09-26): `@sentry/nextjs` v10 only injects
 * the client SDK through `instrumentation-client.ts`. The project had
 * `sentry.client.config.ts` instead, which the SDK explicitly refuses to read —
 * its own build hook prints:
 *
 *   "It appears you've configured a `sentry.client.config.ts` file. Please
 *    ensure to put this file's content into the `register()` function of a Next.js
 *    instrumentation file instead… You can safely delete the file afterward."
 *
 * (`getClientSentryConfigFile` exists in config/webpack.js, but the v10 client
 * entry point comes from `getInstrumentationClientFile` — the four locations
 * checked there are the only ones honoured.)
 *
 * Consequence before this file: every browser-side error (the majority of real
 * reports — render crashes, hydration mismatches, unhandled rejections) was
 * silently dropped. Server/edge errors were fine: `src/instrumentation.ts`
 * already existed and imports sentry.server/edge.config on the right runtime.
 *
 * This is a copy of the old sentry.client.config.ts, kept verbatim so the PII
 * policy stays identical (dataCollection off — see lib/sentry-data-collection — ip_address stripped).
 */
// Sentry is NOT statically imported any more: it was ~40KB of the initial bundle on every
// route, ahead of the font the LCP element needs. `installEarlyErrorQueue` is dependency-free
// and catches anything thrown before the SDK boots, which is what makes the deferral safe.
import { installEarlyErrorQueue, takeEarlyErrors } from '@/lib/early-errors';
import { scrubSentryBreadcrumb, scrubSentryEvent } from '@/lib/sentry-scrub';
import { shouldEnableSentry } from '@/lib/sentry-env';
import { SENTRY_DATA_COLLECTION } from '@/lib/sentry-data-collection';

/* The font sheet promotion that lived here (audit F-1) is gone: since 2026-10-26 the
 * typeface is self-hosted (Alexandria + IBM Plex Sans Arabic, SIL OFL 1.1) from /fonts/ and
 * preloaded in src/app/layout.tsx. A file can be preloaded and cached; the licence-frozen
 * inline sheet could not, which is the whole reason this method existed. */

// Navigation spans are reported from whichever chunk holds the SDK by then; the first
// transitions (before `load`) are the accepted cost of keeping the SDK off the critical path.
export function onRouterTransitionStart(
  href: string,
  navigationType: 'push' | 'replace' | 'traverse',
) {
  void import('@/lib/sentry-boot')
    .then((S) => S.captureRouterTransitionStart(href, navigationType))
    // Fire-and-forget: a failed chunk must not become an unhandled rejection.
    .catch(() => {});
}

const clientDsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
// Deployment gate for the browser bundle — see src/lib/sentry-env.ts. The browser
// cannot read VERCEL_ENV (only NEXT_PUBLIC_* is inlined), so Vercel's
// NEXT_PUBLIC_VERCEL_ENV is the signal; a local `next dev`/`next start` has neither.
const clientVercelEnv = process.env.NEXT_PUBLIC_VERCEL_ENV;

if (typeof window !== 'undefined') installEarlyErrorQueue();

if (
  clientDsn &&
  shouldEnableSentry(clientVercelEnv, process.env.NEXT_PUBLIC_SENTRY_ENABLE_DEV)
) {
  const bootSentry = async () => {
  // Drain the early queue FIRST: on a customer menu with nothing thrown, this is
  // the evidence that lets us skip 175 KB of monitoring the customer pays for on
  // mobile data. A menu that DID throw still reports (the queue is non-empty).
  const earlyErrors = takeEarlyErrors();
  const customerMenu = /^\/[^/]+\/menu(\/|$)/.test(window.location.pathname);
  if (customerMenu && earlyErrors.length === 0) return;

  // Dynamic import: webpack keeps the SDK in its own chunk, off the critical path.
  const Sentry = await import('@/lib/sentry-boot');
  Sentry.init({
    dsn: clientDsn,
    tracesSampleRate: 0.1,
    // No session replays by default — a merchant's dashboard is customer data.
    // Errors still sample, so a broken flow can be replayed on demand later.
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0.1,
    // The browser cannot read VERCEL_ENV (only NEXT_PUBLIC_* is inlined), so without
    // this a production browser error was tagged environment=development, which is
    // exactly how local noise and real customer errors became indistinguishable.
    environment: clientVercelEnv || 'development',
    // PII policy: never send user data. The merchant's customers are PII.
    dataCollection: SENTRY_DATA_COLLECTION,
    beforeSend(event) {
      // Browser events have no `request` object (that's server/edge); the only
      // PII that can appear here is user.ip_address via the Replay integration.
      if (event.user) delete event.user.ip_address;
      // A2: in the browser the token shows up in the event's own URL, in the transaction
      // name (the route path) and in fetch breadcrumbs — this is the runtime where a
      // customer's menu URL is most likely to be reported.
      return scrubSentryEvent(event);
    },
    // A2: the menu URL can carry the token (fragment on new sheets, query on old ones) and
    // fetch breadcrumbs record URLs, so scrub every breadcrumb.
    beforeBreadcrumb(breadcrumb) {
      return scrubSentryBreadcrumb(breadcrumb);
    },
  });

  // Anything thrown before the SDK existed is reported now, once, in order.
  for (const early of earlyErrors) {
    if (early.kind === 'error') Sentry.captureException(new Error(early.message));
    else Sentry.captureMessage(early.message, 'error');
  }
  };

  // IDLE, not `load`. `load` was still inside the interaction window: the SDK chunk (~175 KB
  // brotli, 556 KB parsed) landed as a 355 ms long task at t≈3.8 s — TBT 300 ms and the largest
  // single reason INP risked the 200 ms budget on mid-range Android. requestIdleCallback waits
  // for a genuinely free frame; the timeout keeps the boot guaranteed. Anything thrown before
  // then is already captured by `installEarlyErrorQueue` and replayed on boot.
  const scheduleBoot = () => {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(() => bootSentry(), { timeout: 5000 });
    } else {
      setTimeout(bootSentry, 2500);
    }
  };
  if (document.readyState === 'complete') scheduleBoot();
  else window.addEventListener('load', scheduleBoot, { once: true });
}
