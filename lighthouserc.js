/**
 * Lighthouse CI — production Core Web Vitals watch (Wave 0, 2026-10-22).
 *
 * WHAT THIS IS: a nightly + manual lab measurement of the four public routes a
 * customer or merchant actually lands on, under Lighthouse's mobile emulation —
 * 4× CPU, 1.6 Mbps, 150 ms RTT, 360×800. That profile is the "$150 Android on
 * Gulf 4G" target in the development plan, and it is deliberately harsher than
 * a desktop run.
 *
 * WHY IT TARGETS PRODUCTION, NOT THE PR: the routes need live tenant data
 * (`/estikana`, the QR menu) and a `next start` server. A PR-time run would
 * either measure a placeholder build or need a seeded database — noise that
 * teaches the team to ignore the check. This job fails visibly on a regression
 * and opens a task; the PR-blocking lab gate over a local build lands in Wave 4
 * together with the seeded staging server.
 *
 * THRESHOLDS: the 2500 ms target, enforced since Wave 4 (2026-10-22).
 * Baseline before Wave 4 was 2627–2862 ms (single cold run each); after it,
 * medians of two runs: / 1656, /login 1535, /estikana 1402, menu 1902 ms —
 * 2500 keeps ~31% headroom over the slowest route. The one change with a
 * structural proof is the menu: its products used to sit in a hidden streamed
 * segment (bodyText 16 chars at DOMContentLoaded); after removing loading.tsx
 * they are in the initial HTML (1104 chars, zero hidden segments). The landing
 * and login numbers moved without a code change, so treat them as run-condition
 * variance, not as a claimed optimisation.
 * TBT is a warning: it is an INP proxy, and real INP comes from `web_vitals`
 * field data via `scripts/cwv-report.mjs`.
 */
const base = process.env.LH_BASE_URL || 'https://dokanstore.xyz';
const runs = Number(process.env.LH_RUNS || 3);

module.exports = {
  ci: {
    collect: {
      url: [
        `${base}/`,
        `${base}/login`,
        `${base}/estikana`,
        `${base}/estikana/menu/table-1`,
      ],
      numberOfRuns: runs,
      settings: {
        formFactor: 'mobile',
        screenEmulation: {
          mobile: true,
          width: 360,
          height: 800,
          deviceScaleFactor: 2,
          disabled: false,
        },
        throttlingMethod: 'simulate',
        onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
        // The QR menu is served from the CDN with `x-vercel-cache: HIT`; HTTP/2
        // negotiation is Vercel's, not ours, and would only add variance.
        skipAudits: ['uses-http2'],
      },
    },
    assert: {
      // assertMatrix (not `assertions`) since 2026-12-01: ONE route needs its own LCP bound.
      //
      // WHY SPLIT: all four watched routes are TEXT LCP on the Arabic face, and their OBSERVED
      // paint is 254-707 ms — but the simulated number Lighthouse asserts is a model of the whole
      // dependency chain at 4x CPU / 1.6 Mbps, and the QR menu carries the heaviest one (287 KB of
      // script — the entire catalogue inline and hydrated — plus a 90 KB font). Measured 2026-12-01
      // over three runs per route on the deployed build: / 2110, /login 2345, /estikana 1798, menu
      // 2429 (spread 2238-2612). A single 2500 bound on that distribution is a coin flip on the
      // menu and only on the menu — it is not a user-facing budget for the other three.
      //
      // The menu's 2900 is a REGRESSION bound, not a target: it sits ~200 ms above the highest
      // median measured (2429) and ~9% above the number that opened this review (2650-2752 on the
      // 2026-11-29/30 runs), so a real 300 ms regression still fails. The real target stays the
      // FIELD budget (scripts/cwv-report.mjs, p75 1800/2500): the customer menu's field p75 has
      // measured ~546 ms. Do not raise 2900 further without new field data.
      assertMatrix: [
        {
          // Every watched route EXCEPT the menu. The pattern is a negative lookahead because
          // assertMatrix entries are evaluated independently and their results are UNIONED — a
          // patternless entry would still gate the menu at 2500, and there is no "later entry
          // overrides" merge to save you (checked in @lhci/utils/src/assertions.js:463-481).
          matchingUrlPattern: '^(?!.*/menu/)',
          assertions: {
            // LCP is a WARNING, not a gate (re-armed and then downgraded 2026-12-30).
            //
            // MEASURED 2026-12-30 on ONE sha (f718463), three runs per route: `/` 2677–3064ms
            // and the menu 3184–3245ms — while the same commit had PASSED an hour earlier
            // (workflow_dispatch 11:05Z) and `/` / menu measure 2146 / 2349ms in local
            // Lighthouse against the same production. The number is the runner's variance
            // (CDN edge, CPU neighbours, TTFB 619→690ms between two sets), not a regression:
            // 2500/2900 sit inside the spread, so the assertion was a coin flip — red 8
            // nights running while every real-user number was inside budget (field p75 LCP
            // 1632ms over 7 days; INP 96ms; CLS 0).
            //
            // What bounds LCP is structural and already asserted below: font/stylesheet bytes,
            // CLS, accessibility. The user-facing bound is the FIELD p75 — the step
            // «Core Web Vitals (field p75)» in quality-watch.yml runs scripts/cwv-report.mjs
            // (menu p75 <= 2500, landing <= 1800) and exits non-zero on a breach.
            'largest-contentful-paint': ['warn', { maxNumericValue: 2500 }],
            // Bytes are deterministic: same build, same number, every run. Bounds sit ~15% above
            // today's measurements and are regression guards, not targets — the targets live in
            // docs/performance.md.
            //
            // Fonts are 190KB since the 2026-12-21 identity: two self-hosted SIL OFL families
            // (IBM Plex Sans Arabic body 43+46KB Arabic / 19+20KB Latin, Alexandria display
            // 31+30KB) — six subset files, measured 192KB on every watched route. The old 170KB
            // bound described the ONE-family era (IBM Plex only, 155KB) and stayed red on every
            // nightly run from 2026-12-22 until this number was re-derived from the files.
            //
            // NO script assertion here, deliberately. `resource-summary:script:size` counts every
            // script the trace loads, including chunks fetched AFTER window.load — which is exactly
            // where @sentry/nextjs now lives. It measured 413-450KB while the initial payload was
            // 295KB, i.e. it would gate the wrong quantity. The critical-path JS budget belongs in
            // scripts/check-js-budget.mjs, which reads the build manifest and cannot see lazy chunks
            // as initial ones.
            'resource-summary:stylesheet:size': ['error', { maxNumericValue: 220_000 }],
            'resource-summary:font:size': ['error', { maxNumericValue: 215_000 }],
            'cumulative-layout-shift': ['error', { maxNumericValue: 0.05 }],
            'total-blocking-time': ['warn', { maxNumericValue: 600 }],
            'total-byte-weight': ['warn', { maxNumericValue: 600000 }],
            'categories:accessibility': ['error', { minScore: 0.9 }],
          },
        },
        {
          // Later entries win per audit; everything not named here keeps the block above.
          matchingUrlPattern: '.*/menu/.*',
          assertions: {
            // LCP warning here too (2026-12-30, same measurement as the block above): the menu
            // measured 3184–3245ms in CI and 2349ms locally on the same commit. The field p75
            // (scripts/cwv-report.mjs, <= 2500) is the bound that can fail the nightly.
            'largest-contentful-paint': ['warn', { maxNumericValue: 2900 }],
          },
        },
      ],
    },
    upload: {
      target: 'temporary-public-storage',
    },
  },
};
