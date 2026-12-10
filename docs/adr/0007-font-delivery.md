# ADR 0007 — How the Thmanyah faces reach the browser

**Status:** accepted (2026-10-26) · **Face superseded by** [ADR 0008](./0008-salla-identity.md) (Almarai); delivery rules still binding. · **Supersedes:** the F-1 note in `src/app/layout.tsx` as the
record of *why*, not as a rule (F-1 still governs: the sheet must never become a bundled import).

## Context

The LCP element on every screen is a heading, and headings are set in `thmanyah sans` 700–800.
The licence (`public/thmanyah.css:1-14`) permits the faces only as base64 `data:` URIs inside the
compiled product — no font file at a URL, and **no subsetting**. The two faces are 79 KB each,
158 KB together, incompressible (WOFF2 is already compressed; base64 adds ~33 % and compresses
back to roughly the binary size).

Measured on 2026-10-26 (Lighthouse mobile 360, 4× CPU, 1.6 Mbps):

```
FCP 940 ms · LCP 2661–3487 ms · TBT 106–138 ms · Script 295 KB · CSS 170 KB · Font 155 KB
field p75 LCP on / : 4670 ms (103 samples)
```

FCP is fast. The gap is the brand face arriving. TBT says it is not scripting.

## Final: variable weights + `font-display: optional` (2026-10-26)

`optional` shipped. Instancing the font to 400/700 did **not**: it was 37% lighter and 150ms
faster, but the codebase sets `font-semibold` 143 times, so 400/700 flattened the type
hierarchy — semibold silently became bold. Three instances cost ~87KB (no saving against the
91.9KB variable file), which settles it: the weight axis stays.

```
91,976 B variable, font-display: optional
LCP 1128-1136 ms with a late swap  ->  1124 ms, LCP = FCP
```

The trade is explicit: a first visit that misses the block window shows the system Arabic face
for that page view; the brand face is cached from the second visit. This replaces the "no
fallback ever" stance recorded above — the owner weighed it and chose the metric.

## Outcome — superseded the same day

D1 was taken, measured, and then withdrawn: subsetting is a licence breach, and a 2 s win does
not buy that. The final decision is the one below the line: the UI typeface is **Noto Sans Arabic
(SIL OFL 1.1)** — two subset `.woff2` files (91,976 B), `preload`ed, cacheable, no licence
constraint on any future change. Cold LCP is 1.37–2.58 s (median ≈ 2.1 s) against 2.4–3.0 s
before; repeat visits are ~1.0 s because the font is cached. See docs/performance.md, including
the correction that the 1.09 s figure was a warm-cache artefact.

The Thmanyah experiment stays in the record because its measurements are what proved the LCP was
font-bound, which is what justified changing a brand face at all.

## Outcome (subset experiment, 2026-10-26)

D1 was taken: the faces are subset before embedding (`1c121fc`). 158,224 → 81,104 bytes across
the two faces; inlined CSS 212 KB → 110 KB; font transfer 155 KB → 79 KB.

LCP, same runner, same method: `/` 1329–2427 → **1099** · `/login` 2592 → **1271** ·
`/estikana` 1527 → **1095** · menu 2440–3039 → **1093**.

That is the whole programme's win, and it came from the only lever that was left — bytes.
The three delivery experiments above remain the record of why nothing else worked.

## Decisions

**D-7.1 — One sheet stays (the split was tried).** Shipping `thmanyah-strong.css` (700–800) and
`thmanyah-text.css` (400–600) separately and preloading the strong one measured **neutral**
(2685–2701 ms vs 2661 ms) and cost two files plus a generator change. Reverted (`f9aaa2c`).

**D-7.2 — The heading sheet is NOT render-blocking.** Blocking on it made LCP equal FCP but pushed
FCP from 940 ms to **2452 ms**: the 79 KB still queues behind the critical CSS/JS, so blocking
converts a late paint into a slow first paint. Reverted.

**D-7.3 — No preload of the font sheet.** Preloading the full sheet improved `/` but took the
menu's FCP from 939 ms to **1784 ms**. The menu is the paying-customer surface; the trade was
rejected and reverted (`c45b42e`).

**D-7.4 — JS off the critical path is fine, and shipped.** `@sentry/nextjs` is now dynamically
imported after `window.load`, guarded by `src/lib/early-errors.ts` (two listeners, 25-entry cap,
drained once). LCP moved 2685–2701 → 2419–2685 ms — **inside the noise band**, so this was shipped
for the byte reduction, not as an LCP fix.

## Consequences

- The LCP on public routes stays ~2.4–2.7 s in the lab and ~4.7 s at field p75 until one of the
  two byte-level options is chosen.
- Every future proposal in this space must come with `PERF_RUNS=5 node scripts/perf-baseline.mjs`
  output; single runs are noise (±30 %).
- `lighthouserc.js` reports LCP as a warning at 3000 ms and gates bytes instead.

## Reopening conditions

0. **Already opened and taken:** D1 (subset), 2026-10-26 — see Outcome.


1. **The licence changes** to permit subsetting → subset to Arabic + Latin + punctuation, target
   ≤60 KB total, and expect the field p75 to halve.
2. **The owner accepts a fallback first paint** (`font-display: optional`) → LCP ≈ FCP ≈ 940 ms;
   the brand face appears from cache from the second visit.
3. **A self-hosted, licence-compatible face is chosen** → the whole constraint disappears.

Until one of those happens, delivery tuning is exhausted: three experiments, three reverts, all
measured.

---

## Update 2026-12-10 — the face changed, the delivery rules did not

The owner adopted the Salla identity, so the UI typeface is now **Almarai** (SIL OFL 1.1) — Salla's
own first fallback for their licensed «Ping AR + LT», which makes it the closest legal match to the
brand. What this ADR decided still governs, unchanged:

- **Self-hosted, committed, never fetched at build time.** Eight `.woff2` files under
  `public/fonts/` (300/400/700/800 × Arabic/Latin), served from our origin.
- **`font-display: optional`** on every face; the Arabic Regular is preloaded because the LCP
  element is a heading.
- **`unicode-range` split** so an Arabic-only page never downloads a Latin face.

What changed: Almarai has no variable axis, so the weight set is four static instances. That costs
200 KB on disk but ~48 KB per page (one Arabic + one Latin face per weight in use) — below the
91,976 B the variable pair cost before. `500` resolves to `400` and `600` to `700` by font
matching, which the design system now states explicitly instead of pretending the axis exists.
