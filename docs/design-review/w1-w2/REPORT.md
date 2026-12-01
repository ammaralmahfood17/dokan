# Phase 2 — Visual & a11y review: public + auth pages

> Part of `docs/appllama-design-bar-plan.md` (Phase 2). Target: production `dokanstore.xyz`.
> Date 2026-12-01. Screenshots: this folder (`<slug>__<phone|tablet|desktop>.png`).

## Scope

10 pages × 3 viewports (390 / 768 / 1280):

| Group | Pages |
|---|---|
| W1 marketing/legal | `/`, `/privacy`, `/terms`, `/store-unavailable`, `/subscription-expired` |
| W2 auth | `/login`, `/register`, `/reset-password`, `/update-password`, `/onboarding`¹ |

¹ `/onboarding` redirects to `/login` when unauthenticated (307) — verified, not a defect.

## Automated checks

**Axe (WCAG 2.0/2.1/2.2 A+AA, 3 viewports each):**
- `/`, `/login`, `/register`, `/reset-password`, `/update-password`, `/privacy`, `/terms`,
  `/store-unavailable`, `/subscription-expired` → **0 serious/critical violations** (27/27).
- `/estikana/menu/table-1` (menu, added to the gate in this phase) → **1 finding**, fixed (below).

**Layout / touch targets (live DOM measurement, 30 page×viewport captures):**
- Horizontal overflow: **0** on every page at 390/768/1280.
- Interactive controls under 44px: **0** on every page at every width.

**Visual pass (screenshots reviewed):** login, register, reset-password, landing — hierarchy,
spacing rhythm, contrast and alignment clean; no clipping or misalignment.

## Finding fixed

**F-P2-1 — sold-out product cards failed text contrast (serious).**
`src/components/menu/product-card.tsx` dimmed the whole text block with `opacity-60` when a
product was sold out. That blended the price/currency to `#777976` over the warm surface =
**4.17:1**, below the 4.5 AA floor (axe reported 50 nodes across all three viewports).
Fix: keep the image dimmed + grayscale (non-text) and let the «غير متوفر» badge, the grayscale
image and the absent add-button carry the state — the text stays at full `#1F2320` (15.1:1).

## Environment note (not a product defect)

The authed POS/drawer axe cases could not seed their test user on this run
(`AuthRetryableFetchError` from Supabase Auth over this network). Those authenticated routes are
covered in Phase 4 (merchant) via the `authed-responsive` / e2e matrix, and by the local seeded
a11y run. The 10 public/auth pages here need no seed and all passed.

## Gate change carried with this phase

`e2e/a11y.spec.ts` `PUBLIC_ROUTES` extended from `['/', '/login', '/register']` to all nine
public pages, so the axe gate (3 viewports each) now covers the full pre-auth surface — not just
the three entry points.
