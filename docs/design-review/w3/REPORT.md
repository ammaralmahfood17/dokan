# Phase 3 — Customer path (menu → picker → cart → success)

> `docs/appllama-design-bar-plan.md` §6. Target: production `dokanstore.xyz/estikana/menu/table-1`.
> Screenshots (local, gitignored): this folder.

## Verified on the live app

**Layout — 390 / 768 / 1280:** horizontal overflow **0** at every width; list rows, right-aligned
thumbnails, `+`/`×` affordances and category pills stay aligned; no clipping.

**Product picker (bottom sheet):**
- Opens from a card tap; title = product name, price in `aria-live` so the total announces.
- Mandatory option groups enforce a choice: with nothing selected the primary button is
  **disabled** and the hint reads «اختر من «الحجم»» — no silent mis-priced add.
- `Escape` closes; focus moves into the sheet on open and returns to the trigger on close;
  body scroll is locked; the panel is `role=dialog`.

**Add → cart:** confirming closes the picker, flashes the card, and on the **first** item
auto-opens the cart for review (later adds only toast, so multi-item ordering is not interrupted).
Quantity stepper is 44px; total is recalculated live.

**Cart sheet:** line + chosen size, qty stepper, «تعديل», optional guest name (with the
shared-table explanation), note field with a 0/500 counter, total, and the table-session hint.

**States (code + live):**
- Empty menu → «القائمة فارغة / لا توجد منتجات متاحة حاليًا».
- Sold out → card stays visible, image grayscale, «غير متوفر» badge, `×` instead of `+`, and the
  quick-add path early-returns (server never sees an unavailable line). Text contrast 15.1:1
  (fixed in Phase 2).
- Send failure → explicit toast + an offline queue that keeps the order and retries.
- Cancelled → dedicated success-state variant with the reason (F2).

**No double-submit:** one idempotency key is minted per checkout attempt and reused across
retries (`orderKeyRef`), cleared only on a definitive result; `submitting` disables the CTA. Going
back from the success state cannot resend the order.

**Reduce Motion:** a global `@media (prefers-reduced-motion: reduce)` zeroes animations and
transitions (focus-visible excepted), and the sheet's slide-up/spinner opt out via
`motion-reduce:*`.

## Notes (by design, not defects)

- Opening `/menu/table-1` directly (no QR-scan session) is browse-only: the cart shows
  «امسح رمز QR الموجود على طاولتك» instead of an order CTA. A real customer always arrives
  through the QR, which creates the table session.
- The success screen is interactive state inside the menu client, so browser Back leaves the page
  rather than replaying the send.

## Screenshots

`menu-{390,tablet,desktop}.png`, `picker-{390,tablet,desktop}.png`, `cart-390.png`,
`menu-cart-bar-390.png`.
