# Phase 4 — Merchant dashboard (9 screens)

> `docs/appllama-design-bar-plan.md` §7. Live matrix against `dokanstore.xyz`; visuals from the
> same code on a local dev build with a temporary seeded merchant (fixture deleted after the run).

## Automated matrix — 45 cells, 0 failures

`e2e/authed-responsive.spec.ts` (one seeded merchant, session cookies, fixture swept in afterAll):

| Route | 320 | 768 | 1024 | 1280 | 640@200% |
|---|---|---|---|---|---|
| /dashboard · /pos · /kitchen · /orders · /products · /inventory · /tables · /settings · /analytics | ✓ | ✓ | ✓ | ✓ | ✓ |

Every cell asserts: RTL document, real text rendered, **no horizontal scroll**, **no control
outside the viewport**, and ≥44px touch targets on the touch widths. **Inventory was added to the
matrix in this phase** — it existed as a page but no viewport assertion covered it.

`e2e/a11y.spec.ts` (axe, 3 widths) is also green on the merchant money path — `/dashboard/pos`,
`/dashboard/orders`, the POS checkout surface and `/dashboard/products` — plus the nine public
routes. Combined run: **67 passed, 10 skipped (webkit/target-specific), 0 failed**.

## Visual review (phone + desktop)

Reviewed: POS, kitchen, orders, products, inventory, analytics, settings, tables, dashboard home.

- **Empty states are real, not blank boxes:** POS «ما فيه منتجات متاحة حاليًا» + where to fix it;
  kitchen «بانتظار الطلبات…»; products CTA «أضف أول منتج»; analytics keeps its four stat cards
  (0.000 BHD …) and explains «أول طلب سيظهر هنا»; inventory has per-tab empty copy.
- **Charts stay accessible when empty:** each plot is `role="img"` with an `aria-label` that
  enumerates the values or says «لا توجد طلبات».
- **Money path composition:** POS bottom bar shows «السلة فارغة · 0.000 BHD»; stage/type counters
  are separate rows (order types above, stages on the board) — reviewed and confirmed distinct.

## Defect found and fixed

**F-W4-1 — the notification banner collapsed at 390px.** «إشعارات الطلبات غير مفعّلة…» shared one
`flex flex-wrap` row with the icon, the CTA and the dismiss button, so the sentence was squeezed
into a ~120px column (6 lines) while the CTA held its width — unreadable next to a centred button
that dominated the card.
Fix (`src/components/dashboard/notifications-banner.tsx`): the copy now owns a full line with the
icon and dismiss, and the CTA drops below it — full-width on phones, inline from `sm:` up.
Verified on a fresh 390px capture: 3 readable lines + full-width CTA.

## Method note

Screenshots come from a temporary spec that seeds one merchant through the service-role helper,
captures all nine pages at 390 and 1280, then deletes the fixture. The spec is not committed — the
durable gate is the responsive matrix above.
