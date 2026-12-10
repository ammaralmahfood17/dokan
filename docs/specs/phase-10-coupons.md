# Spec — Coupons (phase 10)

**Status:** ready to implement · **blocking input:** one accounting line (§3) · **owner decision recorded 2026-12-10:** none yet
**Why a spec and not a commit:** a coupon changes `orders.total_amount`, and `total_amount` is what the
VAT invoice extracts tax from and what the Z-report nets. Every rule below exists because breaking one
of the six money invariants in `references/money-invariants.md` produces a report that lies.

---

## 1. Scope (v1)

A coupon is a **discount on the payable total of one order**. Nothing else.

- Percent (`kind='percent'`, `value` 1–100) or fixed amount (`kind='fixed'`, `value` in the shop currency).
- Optional: `min_subtotal` (pre-discount), `starts_at`, `ends_at`, `max_uses`, `max_uses_per_phone`.
- One coupon per order. No stacking in v1 — a second coupon is refused, not summed.
- Not combinable with a manual line discount (there is none today) and never applied to delivery fees
  (there are none today) — both are future rules, stated here so they are not invented later.

## 2. Model

```sql
create table public.coupons (
  id uuid pk, project_id uuid fk,
  code text not null check (code ~ '^[A-Z0-9]{4,20}$'),     -- stored upper-case, unique per project
  kind text not null check (kind in ('percent','fixed')),
  value numeric(12,3) not null check (value > 0),
  min_subtotal numeric(12,3) not null default 0 check (min_subtotal >= 0),
  max_uses integer check (max_uses is null or max_uses > 0),
  max_uses_per_phone integer check (max_uses_per_phone is null or max_uses_per_phone > 0),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (project_id, code)
);

create table public.coupon_redemptions (
  id uuid pk, project_id uuid fk, coupon_id uuid fk, order_id uuid fk unique,
  phone text,                 -- canonical form via public.loyalty_phone()
  discount numeric(12,3) not null check (discount > 0),
  created_at timestamptz not null default now(),
  unique (coupon_id, order_id)
);
```

`orders` gains `coupon_id uuid`, `discount_total numeric(12,3) not null default 0`.
Both nullable/defaulted → additive, no existing row changes meaning.

**The coupon never touches `order_items`.** Line prices stay the priced truth; the discount is a
property of the ORDER. That is what keeps a refund of one line (`split_order`, `modify_order_items`)
from having to redistribute a discount across items.

## 3. Accounting rule (THE decision this spec is waiting on)

Default and recommendation, matching Bahrain practice where displayed prices are VAT-inclusive:

> The discount reduces the **gross** total. VAT is then extracted from the DISCOUNTED gross:
> `vat = round(total × r / (100 + r))`, `net = total − vat`.

Consequence: a 10% coupon reduces net revenue and VAT by 10% each. The invoice prints
`subtotal (gross before discount)`, `discount`, `total`, `vat (extracted)`, `net`.

The alternative (discount on the net, VAT unchanged) is refused as the default because the customer
pays less VAT-inclusive money and the tax authority expects the tax to follow the money.

**Change this line only with the owner's explicit words**, and record them in the migration manifest.

## 4. RPCs (the only way the total moves)

| Function | Called by | Rule |
|---|---|---|
| `coupon_validate(p_slug, p_code, p_subtotal, p_phone)` | public menu, before submit | read-only; returns the discount it WOULD give, or the refusal code |
| `apply_coupon(p_order_id, p_code)` | cashier (POS) / menu order page | only on an **unpaid, non-cancelled** order; recomputes `total_amount`, writes `coupon_id`, inserts the redemption row |
| `coupon_remove(p_order_id)` | cashier | restores the pre-discount total from `order_items`; deletes the redemption row of an unpaid order |
| `coupon_redeem_for_phone(p_coupon_id, p_phone)` | internal (count helper) | `max_uses_per_phone` |

Refusals (exact codes, each with a test): `COUPON_NOT_FOUND`, `COUPON_INACTIVE`, `COUPON_EXPIRED`,
`COUPON_NOT_STARTED`, `COUPON_MIN_SUBTOTAL`, `COUPON_EXHAUSTED`, `COUPON_PHONE_LIMIT`,
`COUPON_ALREADY_APPLIED`, `COUPON_ORDER_PAID`, `COUPON_ORDER_CANCELLED`.

## 5. Invariants it must not break

1. **`total_amount` is the payable truth.** After `apply_coupon`, `total_amount = subtotal − discount`,
   never negative, never zero-by-rounding (a fixed coupon larger than the subtotal is clamped to the
   subtotal, and the redemption row records the clamped amount).
2. **The invoice keeps working.** `issue_invoice` reads `total_amount`; `net/vat` are extracted from
   it. Add `discount_total` and the pre-discount subtotal to the invoice payload so the PDF can show
   the discount line — but the hash/totals stay derived from `total_amount`.
3. **The Z-report nets correctly with no new bucket.** A discount is not money movement: `net_total`
   = sum of `total_amount` over non-cancelled orders is already net of discounts. `unpaid` follows
   `total_amount` too. No bucket may be added for a coupon.
4. **Refunds follow what was paid.** `refunds.amount` is `amount_paid`, never the pre-discount total.
   A cancelled paid order refunds the discounted amount.
5. **Stock is untouched** by a coupon, in both directions.
6. **A paid order cannot be re-priced.** `apply_coupon` refuses `paid_at is not null`; the cashier must
   refund + re-ring, which is the path the money model already supports.

## 6. Surfaces

- Dashboard → المنيو/العروض: list, create, deactivate (owner). Shows uses/cap.
- POS: a «كوبون» field on the payment sheet, applies before payment; the discount line appears in the
  total block and on the printed receipt.
- Menu: an optional code field before submit (only when the shop has an active coupon), validated by
  `coupon_validate` before the order is created; the order page then shows the applied discount.

## 7. Test plan (the part that makes this shippable)

**Pure (vitest):** percent rounding to 3 decimals, fixed clamping, min-subtotal boundary (equal is
allowed), code normalisation, expiry boundary (ends_at inclusive? — pin it: exclusive).

**pgTAP:** tables/RLS/grants; every FK indexed; `apply_coupon` on a paid order raises
`COUPON_ORDER_PAID`; on a cancelled order `COUPON_ORDER_CANCELLED`; a second coupon
`COUPON_ALREADY_APPLIED`; the same phone twice `COUPON_PHONE_LIMIT`; a fixed coupon larger than the
subtotal clamps and never yields a negative total; the redemption row is unique per order.

**Behavioural probe (production, rolled back):** order 10.000 → 10% coupon → total 9.000, invoice
`vat = round(9.000×10/110) = 0.818`, `net = 8.182`; Z-report `net_total` equals the pre-coupon day
minus 1.000 exactly; cancel + refund moves 9.000, not 10.000.

## 8. Acceptance criteria

- [ ] No bucket added to `close_business_day`; the day's numbers reconcile before and after a coupon.
- [ ] Invoice prints the discount line and the extracted VAT matches §3 to the mill.
- [ ] Every refusal code has a test, and the forbidden calls are refused by the FUNCTION, not the route.
- [ ] A coupon cannot be applied twice to one order, by any path (route, RPC, replay).
- [ ] Removing a coupon restores exactly the pre-discount total from `order_items`.
