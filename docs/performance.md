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

## Next action

Answer D1/D2 in `docs/adr/0007-font-delivery.md`. Until then, further delivery tuning is
measurably pointless: three of the four levers in that space have been tried and reverted with
numbers.
