# Performance run — 2026-12-30

Scope: the 15-point performance brief. This file records what was measured, what was
already in place before any edit, what changed, and what was **not** changed because the
measurement did not justify it. Numbers are the median of 3 runs unless marked as field data.

## 1. Field baseline (real users, `web_vitals`, 14 days, p75)

13,093 beacons, 2026-12-15 → 2026-12-29:

| metric | p75 | p95 |
|---|---|---|
| TTFB | 491 ms | 1579 ms |
| FCP | 1661 ms | 2651 ms |
| LCP | 1436 ms | 2820 ms |
| INP | 88 ms | 160 ms |
| CLS | 0 | 0 |

Worst routes by p75: `/dashboard` FCP **2339 ms** (n=371), `/dashboard/kitchen` LCP **2297 ms**
(n=259), `/estikana/menu/table-1` FCP **1043 ms**, LCP **1232 ms**, TTFB **323 ms** (n=180).

## 2. Lab probe (live origin, mobile 375×812, 1.6 Mbps, 150 ms RTT, 4× CPU)

`node scripts/perf/probe.mjs https://dokanstore.xyz/estikana/menu/table-1`, median of 3:

- TTFB 619 ms · FCP 1940 ms · load 3360 ms
- total **445 KB**: JS **207 KB**, fonts **138 KB**, CSS 69 KB (as transferred), images 30 KB
- HTML itself: 17.6 KB gzipped (243 KB raw, 26 product cards server-rendered)

## 3. What was already true before this run (checked, not assumed)

1. **Images** — `next/image` with `fill`, explicit `sizes`, `quality={65}`, blur placeholder,
   `priority` only on the first card, storage normalised to WebP. 26 images, 30 KB transferred.
2. **Lazy images** — default `loading="lazy"` on every card except the priority one.
3. **Duplicate requests** — the QR menu's status poll only starts for a device that has
   ordered before (`localStorage dokan-has-ordered`); `useDeferredValue` keeps typing off the
   render path; there is no per-keystroke API call to debounce (search filters in memory).
4. **Payload** — menu data is read through `unstable_cache` tagged per project and purged by
   `/api/revalidate-menu`, so a table scan does not hit the database. HTML is 17.6 KB gzipped.
5. **Indexes** — `EXPLAIN (ANALYZE)` on the hottest list query: 0.7 ms, 51 shared buffers,
   using `idx_orders_project_created`. Composite/partial indexes already exist for orders by
   status, by table, by session and unpaid, sessions open/closed, service requests open.
6. **N+1** — the dashboard resolves 12 independent reads in one `Promise.all`; the kitchen reads
   orders and their items in a single embedded select (`select('*, tables(number), order_items(*)')`),
   and the POS pulls only `order_items(product_id)` for the page it shows.
7. **Caching** — `unstable_cache` + tag revalidation (above); `/api/public/status-board` sends
   `s-maxage=3, stale-while-revalidate=10`.
8. **Skeletons** — `loading.tsx` exists for dashboard, kitchen, orders, pos, products, tables,
   settings, analytics, login, onboarding, super-admin.
9. **Code splitting** — cart, success screen, «طلباتي» and product picker were already
   `next/dynamic`; `optimizePackageImports` for `lucide-react` and `sonner`; Sentry's browser
   SDK is deferred behind `installEarlyErrorQueue`, not in the first byte.
10. **Weak network** — `OfflineBanner` on the menu and dashboard, retry/backoff on the order
    status poll, POS offline queue.
11. **Fonts** — self-hosted, per-script subsets, `font-display: optional` on all six faces,
    188 KB total on disk, budget asserted in `src/lib/font-payload.test.ts`.
12. **Streaming AI** — not applicable: the product has no LLM surface.

## 4. Changed in this run

`src/app/[projectSlug]/menu/[tableSlug]/menu-client.tsx`: «فاتورتك» (`TableBillSheet`) is now
`next/dynamic` with `ssr: false`, matching the cart/success/«طلباتي» sheets. The sheet can only
open after the shop accepts a bill request, so it has no place in the guest's first byte.

**Measured effect: none within noise** — 446 KB → 445 KB total, JS 208 KB → 207 KB. It is kept
because it is consistent with the other sheets and removes a component the guest cannot reach
from the initial graph; it is *not* reported as a speedup.

## 5. Deliberately not changed

- **Preloading three Arabic faces (124 KB)** — with `font-display: optional` the first visit
  paints in the system face anyway, so the preload mostly warms the cache for the second visit
  while competing with JS on a 1.6 Mbps link. Trimming it to the body face is the single
  biggest remaining lever on the customer menu, but it is an identity decision (ADR-0007) and
  needs the owner's call, not a silent edit.
- **Font subsetting beyond per-script** — would trade Latin brand names for ~20 KB.
- **Dashboard streaming boundaries** — `/dashboard`'s FCP p75 of 2.3 s is the worst field
  number, but proving a `<Suspense>` split helps needs an authenticated production measurement,
  which this run did not have. Do it with a real login before changing the page.

## 6. How to re-measure

```bash
node scripts/check-js-budget.mjs                       # repo-wide JS/CSS ceiling
node scripts/perf/probe.mjs https://dokanstore.xyz/<slug>/menu/<table>   # lab, throttled
node scripts/cwv-report.mjs                            # field p75, weekly
```
