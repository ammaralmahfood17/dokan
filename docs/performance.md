# Performance ledger

Numbers, dates, and the experiment that produced each one. No estimates.

**Method:** Lighthouse 12.6, mobile 360 px, 4× CPU, 1.6 Mbps, median of 3 unless stated.
Field: `node scripts/cwv-report.mjs` (CrUX-style p75 over the app's own RUM).

## The one number that matters

| Route | Field p75 LCP | Samples | Budget |
|---|---|---|---|
| `/` | **4670 ms** | 103 | 1800 ms |
| `/super-admin/subscriptions` | 3456 ms | 44 | — |
| `/dashboard` | 2044 ms | 67 | — |
| `/dashboard/tables` | 1472 ms | 78 | — |

The landing is the only public route over budget, and it is 2.6× over.

## What was tried, and what it measured — 2026-10-25/26

| # | Change | FCP | LCP | Verdict |
|---|---|---|---|---|
| 0 | Baseline: one 159 KB sheet, `media="print"` + flip | 940 | 2661–2701 | reference |
| 1 | Preload the whole sheet | 940 | improved on `/` | **reverted** — menu FCP 939 → 1784 ms |
| 2 | Split by weight + preload 700–800 | 940–1397 | 2685–2701 | **reverted** — neutral, +2 files |
| 3 | 700–800 sheet render-blocking | 2452 | 2452 | **reverted** — LCP = FCP, but FCP +1.5 s |
| 4 | Sentry after `load` + `optimizePackageImports` | 919–1397 | 2419–2685 | **shipped** (`b56d9ce`), inside the noise band |
| 5 | **Subset the faces (D1)** — 158 KB → 81 KB | 937–1136 | **1093–1271** | **shipped** (`1c121fc`) — the one that worked |

Run-to-run spread on the *same build*: 2661 → 3487 ms (±30 %). Anything smaller than ~700 ms
is not a result; it is a coin flip.

## Result — 2026-10-26, after the subset

| Route | LCP before (font 155 KB) | LCP after (font 79 KB) | Δ |
|---|---|---|---|
| `/` | 1329–2427 | **1099** | −0.2…−1.3 s |
| `/login` | 1136–2592 | **1271** | −0.3 s |
| `/estikana` | 1124–1527 | **1095** | −0.4 s |
| `/estikana/menu/table-1` | 2440–3039 | **1093** | **−1.3…−1.9 s** |

The menu — the one surface a paying customer loads on a phone at a table — moved by ~2 s.
The font transfer went 155 KB → **79 KB**; the sheet 212 KB → 110 KB; inlined bytes
158,224 → 81,104. Visual check: 540 px screenshots of `/` and the menu show correct joins,
no tofu, no clipped diacritics.

With the floor at ~1.1 s the ±30 % runner noise is ±380 ms, so the LCP assertion is back to a
hard **error at 2500 ms** — a 2× regression bound, not a wish.

## What the numbers say

1. **TBT is 106–138 ms.** The 1.7 s between FCP and LCP is not scripting and not layout.
2. **The LCP element is `h1.landing-title`**, painted in the brand face, which lives in a
   158 KB inline base64 sheet (`public/thmanyah.css`). Under throttle that sheet lands at
   ~3.5 s.
3. **Priority changes do not help** (experiments 1–3): the sheet queues behind ~370 KB of
   CSS + JS regardless of `preload`, `fetchpriority`, or render-blocking. Blocking converts
   the wait into a slower first paint instead of removing it.
4. Therefore **the only two levers left are byte-level**, and both need an owner decision:
   - **Reduce the bytes** — Thmanyah subsetting, ~158 KB → ~40 KB. Blocked: the licence says
     "nothing is renamed, modified or subsetted" (`public/thmanyah.css:1-14`).
   - **Stop needing them for the LCP text** — `font-display: optional`, so first paint uses the
     fallback and the brand face appears from cache. LCP ≈ FCP ≈ 940 ms, at the cost of the
     brand face on a customer's first visit.

## Guards now in place

- `scripts/perf-baseline.mjs` — median-of-N with the spread printed; a 300 ms "win" on a
  900 ms spread cannot be claimed again.
- `lighthouserc.js` — LCP is a **warning** at 3000 ms (it cannot be gated while ±30 % noisy);
  stylesheet and font **bytes** are hard errors (~15 % above today). Script bytes are deliberately
  *not* gated there: `resource-summary:script:size` counts chunks fetched after `load` (Sentry now
  lives there), so it measured 413–450 KB against a 295 KB initial payload — the wrong quantity.
- `node scripts/cwv-report.mjs` — the field p75, which is the number that decides whether any
  of this worked.
- `src/lib/early-errors.test.ts` — the deferral cannot silently swallow the first errors.

## Final state — 2026-10-26 (`font-display: optional`, variable weight axis kept)

Two levers were tried. One stuck, one was reverted after it damaged the type system.

| Step | Payload | LCP (lab, local throttled) | Verdict |
|---|---|---|---|
| `swap` + variable | 91,976 B | 1128–1136 ms (late repaint) | reference |
| `optional` + variable | 91,976 B | **1124 ms, LCP = FCP** | **shipped** |
| `optional` + instanced 400/700 | 57,508 B | 976–984 ms | **reverted** |

The instanced version was 37% lighter and 150 ms faster, and it was still wrong: the codebase
sets `font-semibold` **143 times** and `font-medium` 8 times, so shipping only 400/700 made every
one of those render bold. Three instances (400/600/700) cost ~87KB — no saving against the
variable file — so the weight axis stays. **150 ms does not buy a design change.**

`optional` is where the LCP win actually came from: it removes the late swap, so LCP equals FCP
whether the face is 22KB or 71KB. Cost: a first visit that misses the ~100ms block window paints
in the system Arabic face and does not swap in that page view; the brand face is cached from the
second visit.

## Previous state — typeface replaced

D1 (subset the licensed face) ran, proved the win, and was then superseded: the licence forbids
subsetting, so keeping it meant shipping a violation. The owner chose the clean route instead —
**replace the UI typeface with Noto Sans Arabic (SIL OFL 1.1)**, and then, on 2026-12-10, with
**Almarai** for the Salla identity: four static weights (300/400/700/800) × Arabic/Latin, 200 KB
on disk but ~48 KB per page (one face per range in use) — still well under the pair it replaced.

| | Thmanyah (before) | Noto Sans Arabic (2026-10 → 12) | Almarai (now) |
|---|---|---|---|
| Payload | 158 KB inline base64 in a 212 KB sheet | 91,976 B in two `.woff2` files | 200,404 B in eight (4 weights × 2 ranges) — **~48 KB per page** |
| Weights | 2 ranges (400–600, 700–800) | 100–900, one variable axis | 300 / 400 / 700 / 800, static — Salla's set |
| Delivery | print-media sheet, flipped by JS, uncacheable | `preload` + browser cache, no JS | `preload` (Regular) + one face per unicode-range + cache |
| Licence | no subsetting, no hosting | OFL: both allowed, `OFL.txt` ships alongside | OFL 1.1, `public/fonts/OFL.txt` |
| LCP (cold) | 2.4–3.0 s | **1.37–2.58 s** (median ≈ 2.1 s) | not re-measured; the Regular face is preloaded at High priority |
| LCP (warm) | ~2.7 s (the sheet is not cache-friendly) | **~1.0–1.1 s** (font is cached) | ~1.0–1.1 s (same caching behaviour) |

**Correction, because an earlier line in this file claimed ~1.1 s flat:** the 1093–1271 ms runs
measured during the subset experiment were warm-cache artefacts — LHCI reuses the browser profile
across its three runs, and the alternating 155 KB/79 KB transfers are the proof. Cold, the font is
preloaded at **High** priority at t=0 but on a 1.6 Mbps link it still finishes at ~1.4 s because
71 KB queues behind ~370 KB of CSS + JS. That queue is the remaining work, and it is a bundle
problem (Phase 2 of the plan), not a font problem.

Nothing about the licence is now load-bearing on performance: the font is a normal asset that
can be cached, preloaded, and replaced.

## Initial bytes per route — measured 2026-10-26

`node scripts/check-route-budgets.mjs` counts resources whose request STARTS before
DOMContentLoaded (the critical path), not everything the trace sees.

| Route | Initial JS | After | Ceiling |
|---|---|---|---|
| `/` | 160 KB | — | 186 KB |
| `/login` | **246 KB** | **175 KB** (−71 KB) | 195 KB |
| `/estikana/menu/table-1` | 214 KB | — | 236 KB |

The login page was the heaviest because it statically imported `@supabase/supabase-js` for a
client that is only needed when the form is submitted; it is now a dynamic import inside the
submit handler. The menu's JS is the interface a customer taps at the table, so its ceiling
follows the measurement instead of forcing a cut.

The check runs in `quality-watch` (Responsive job) as a hard gate: bytes are deterministic,
which is why they can be asserted where LCP is only bounded.

## Next action

Delivery is done and legal. What is left is the queue in front of the font:

1. Measure the landing's initial JS with `node scripts/check-js-budget.mjs` and a per-route
   breakdown (the plan's Task 2.2), then cut it — every 100 KB removed moves the font ~0.5 s
   earlier on a phone.
2. Only if that stalls: `font-display: optional` makes LCP = FCP (≈0.95 s) at the cost of the
   brand face on a first visit. It is now a performance trade, not a licence one.
3. Watch the field p75: `node scripts/cwv-report.mjs`, weekly.
