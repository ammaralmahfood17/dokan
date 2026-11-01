/**
 * The only module allowed to import `@sentry/nextjs` in the browser.
 *
 * Why: `import('@sentry/nextjs')` pulls the package's whole index — which re-exports
 * `replayIntegration` (rrweb, ~90 KB min) and `feedbackIntegration`, integrations this app never
 * installs. Measured 2026-11-01: the SDK chunk was 556 KB parsed / 175 KB brotli, and 138 KB of it
 * was code the page never ran. Re-exporting the four symbols we do use keeps the unused ones out of
 * the graph (`@sentry/nextjs` declares `sideEffects: false`), while the dynamic import in
 * `instrumentation-client.ts` still keeps the chunk off the critical path.
 */
export {
  init,
  captureException,
  captureMessage,
  captureRouterTransitionStart,
} from '@sentry/nextjs';
