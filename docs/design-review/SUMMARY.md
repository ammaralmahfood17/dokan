# Appllama design bar — execution ledger (phases 0→7)

> Plan: `docs/appllama-design-bar-plan.md`. Each phase has its own review folder
> (`docs/design-review/w*/`) and its own commit, so any single phase can be reverted alone.

| Phase | Scope | Outcome | Evidence |
|---|---|---|---|
| **0** | Foundation: gates + dark-mode decision | `check-design-gates.mjs` v2.2 — hex, gradient, physical CSS, letter-spacing, English leak, spelling, currency, emoji (`.tsx`), **and** a wildcard-class rule over `src` + `docs/*.md`; comments stripped before matching so documented examples never masquerade as violations; `HEX_ALLOW` justified per file. Dark mode decision recorded. | gate clean on 281 files + negative controls |
| **1** | Mechanical sweep | 4 spelling fixes (`حالياً`→`حاليًا`), hex → tokens, sold-out text contrast 4.17 → 15.1:1. | `docs/design-review/` + tests |
| **2** | Public + auth (10 pages × 3 viewports) | 0 overflow, 0 sub-44px controls, axe clean on 9 public routes; **sold-out card contrast fixed** (50 axe nodes). | `w1-w2/REPORT.md` |
| **3** | Customer path | Picker enforces mandatory options (disabled CTA + hint), Escape + focus restore, first add opens cart, idempotency key kills double-submit, offline queue, cancelled-with-reason. | `w3/REPORT.md` |
| **4** | Merchant dashboard (9 screens) | 45-cell matrix (320/768/1024/1280/640@200%) all pass; axe clean on pos/orders/checkout/products; **banner squeeze at 390 fixed**; inventory added to the matrix. | `w4/REPORT.md` |
| **5** | Super-admin (5 screens) | 7/7 functional on production; **analytics 126px overflow fixed** (day-number labels); 30-day retention test corrected; responsive gate added (320/390/1280). | `w5/REPORT.md` |
| **6** | Motion + navigation | `docs/navigation-matrix.md`; 4 one-way transitions moved to `replace` (logout ×2, end impersonation, analytics range); reduce-motion contract documented. | matrix doc |
| **7** | Full verification + deploy | CI green, Vercel READY, prod smoke, matrix re-run post-deploy. | below |

## Phase 7 numbers (on `12ad75e`)

- CI: `Typecheck · Lint · Build` ✅, `Fresh database · Security assertions` ✅, `E2E is configured` ✅.
- Local gates: `tsc` clean · `lint` 0 warnings · design gates clean (281 files) · `check:rtl` clean ·
  **558/558 unit tests**.
- Production: `/`, `/login`, `/estikana/menu/table-1`, `/api/health` → 200; health `database.ok`
  20ms; 7 migrations from this audit applied.
- `super-admin.spec.ts` on production: **7/7**.
- `a11y + authed-responsive` on production: **72 passed, 10 skipped (webkit/target-specific), 0 failed**
  — that is 27 public axe cells, the authed axe surfaces (pos/orders/checkout/products) and the
  45-cell merchant matrix.

## Defects this execution found and fixed (not cosmetic)

1. **Dev-breaking CSS poisoning** (phase 0/2 follow-up): a prose class literal (`var(--radius-*)`)
   was compiled by Tailwind into invalid CSS and 500'd every `next dev` page — invisible to CI
   because the production build never emitted that candidate. Root fix: `source(none)` + `@source`
   pinned to `src/`, plus a gate that flags the shape in docs.
2. **Sold-out menu text** at 4.17:1 (50 axe nodes) → 15.1:1 by dimming the image, not the text.
3. **Notification banner** collapsed to a 6-line column at 390 → stacked layout.
4. **Super-admin analytics** overflowed the page 126px at 390 → day-number labels.
5. **Four navigation transitions** used `push` where Back must not re-enter the page.

## Honest gaps

- `next dev` was broken before this work and no test covered it; the gate that prevents recurrence
  checks the *text shape* and the Tailwind source pin, but a future Tailwind/Next upgrade should
  re-run a cold `npm run dev` as part of release checks.
- Webkit-specific cells are skipped on this runner (no WebKit browser installed locally); they run
  in `quality-watch` on CI.
- Authed screenshots are produced with a temporary seeded fixture and are not versioned (PNGs are
  gitignored deliberately so the repo stays lean).
