# Navigation & motion matrix

> `docs/appllama-design-bar-plan.md` §9 (Phase 6). Describes what the app actually does — measured
> from the source, not aspirational.

## 1. Motion tiers (tokens, never raw ms)

| Token | Value | Used for |
|---|---|---|
| `--motion-instant` | 100ms | border/shadow focus feedback, hover affordances |
| `--motion-fast` | 150ms | daily controls: buttons, links, chips, row hover |
| `--motion-base` | 200ms | surfaces that change state (toggles, cards) |
| `--motion-modal` | 240ms | sheets, drawers, modals (enter/exit) |

Audit: the tokens are referenced **39×** across the stylesheet; there are **zero** raw
`duration-[NNNms]` utilities in components, so daily interactions cannot drift above the 150ms
budget. No parallax, no scroll-jacking, no decorative loops.

Named animations are limited to four: `slide-up` (sheets/drawers), `fade-in` (sidebar), `spin`
(loaders), `pulse` (skeletons). Nothing animates on scroll or on tab switch — those are browser
behaviour, per the hesitation rule.

## 2. Transition matrix

| From → to | Kind | Handler | History |
|---|---|---|---|
| login → destination | push | `router.push(dest)` | forward |
| register → login | push | `router.push('/login')` | forward |
| onboarding (create store) → dashboard | push | `router.push('/dashboard')` | forward |
| update-password (success) → dashboard | push | `router.push('/dashboard')` | forward |
| update-password (invalid/expired) → login | **replace** | `router.replace('/login')` | one-way |
| onboarding (unauthenticated) → login | **replace** | `router.replace('/login?next=/onboarding')` | one-way |
| onboarding (already has store) → dashboard | **replace** | `router.replace('/dashboard')` | one-way |
| analytics range chip (7d/30d/today) | **replace** | `router.replace('?range=…')` | one-way (a filter is not a place) |
| logout (tenant sidebar) | **replace** | `router.replace('/login')` | one-way |
| logout (super-admin header) | **replace** | `router.replace('/login')` | one-way |
| end impersonation | **replace** | `router.replace('/super-admin/subscriptions')` | one-way |
| any product / cart / payment / drawer | sheet overlay | local state | **no history** (Escape or backdrop closes) |

Rule applied in Phase 6: anything that must not be re-entered with **Back** uses `replace`; a
placeholder is never a history entry, which is why sheets and modals never push a route.

## 3. Layers consume Escape

Every overlay closes on `Escape`, and the sheet/modal implementations also restore focus to the
trigger and lock background scroll:

`ui/modal.tsx` · `menu/sheet.tsx` · `dashboard/orders/order-detail-sheet.tsx` ·
`dashboard/table-session-drawer.tsx` · `pos/pos-payment-sheet.tsx` · `pos/pos-addon-picker.tsx` ·
`pos/pos-mobile-cart.tsx` · `pos/pos-client.tsx` · `dashboard/settings/settings-client.tsx` ·
`dashboard/app-sidebar.tsx`.

Tab / scroll / back keep native behaviour: no custom swipe handlers on tabs, no horizontal scroll
capture on carousels that would fight the browser gesture.

## 4. Reduce Motion

`@media (prefers-reduced-motion: reduce)` sets `animation: none` and `transition: none` on every
element, with a single documented exception: `*:focus-visible` keeps its colour transition so the
focus ring still appears. That is stricter than "collapse spatial movement to a cross-fade" — a
user who asks for less motion gets none, and state changes remain instantaneous and legible.

## 5. Verification

- Live check on the menu: the product picker opens, `Escape` closes it, focus returns to the card;
  the cart sheet behaves the same (Phase 3 captures).
- `e2e/a11y.spec.ts` exercises the same overlays with axe at three widths.
- The four `push`→`replace` corrections above are the only navigation changes this phase needed;
  all previously-correct one-way transitions (auth recovery, onboarding guard) were already
  `replace`.
