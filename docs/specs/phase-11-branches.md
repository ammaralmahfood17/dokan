# Decision — Branches (phase 11 / wave 4)

**Status:** blocked on ONE answer from the owner · **cost of guessing:** a data-isolation mistake in
RLS is the kind that leaks one shop's customers into another's, and it is not reversible by a UI fix.

---

## What exists today

`tables.branch_id` and `products` are per PROJECT; there is no `branches` table, and a project is one
shop. Phase 1 of the business plan calls for "more than one branch, one dashboard". The competitor
sells it as: per-branch link, QR and prices, one dashboard, and a **loyalty card shared by all
branches** so stamps collected in one branch can be redeemed in another.

## The one question

> **Does a customer's stamp card belong to the SHOP or to the BRANCH?**

Everything else is engineering that follows from that sentence.

### Option A — shared card (recommended)

The card belongs to the shop: `customers` and `loyalty_events` stay keyed by `project_id`; a branch is
only where the stamp happened (an extra `branch_id` column on the event, for reporting).

- **Pros:** matches how people think about a brand; the competitor does exactly this; acquisition is
  stronger (a customer gained in one branch is usable in all).
- **Cons:** a branch that stamps heavily funds rewards redeemed elsewhere. If the owner runs branches
  as separate P&Ls, this needs an internal transfer rule — a REPORTING rule, not a schema one.
- **Work:** `branches` table + `branch_id` on `tables`, `orders`, `loyalty_events`, `products` prices
  (price overrides), RLS unchanged (still project membership), dashboard branch switcher, per-branch
  menu slug (`/[project]/[branch]/menu/...` or `/[project]/menu/[table]` where the table knows its
  branch).

### Option B — card per branch

`customers.project_id` → `customers.branch_id`; the same phone becomes two cards.

- **Pros:** each branch owns its retention; a franchise can be split cleanly later.
- **Cons:** the customer who visits two branches gets two half-full cards and stops believing in the
  card. Requires a merge tool for the day the owner changes their mind, and every loyalty query gains
  a branch filter — including the counter link, the gift claim and the prepaid balances, each of which
  becomes a place to leak across branches.

## Why A is recommended

1. The failure mode of B is a customer-visible broken promise; the failure mode of A is an accounting
   conversation between the owner's own branches.
2. B multiplies the security surface: four token-scoped RPCs (`counter_stamp`, `loyalty_gift_claim`,
   `prepaid_sell`, `prepaid_redeem`) would each need a branch check, and a missed one crosses shops.
   A keeps every existing authorisation exactly as it is — membership in the project.
3. A is reversible into B (split by `branch_id` later); B is not reversible without a merge.

## What is needed to start (after the answer)

1. `branches` table (project_id, name, slug, is_active, address) + `branch_id` on `tables`, `products`
   (nullable = inherits), `orders` (stamped at creation), `loyalty_events` (stamp location).
2. Menu route resolves `(project, branch)` → the same page, filtered; QR prints the branch path.
3. Dashboard: a branch switcher in the header; every list already filters by `project_id`, so the
   switch adds one predicate and a default ("all branches") for the owner.
4. Fiscal: one VAT registration (Bahrain) but a per-branch address on the invoice — `projects` keeps
   the legal identity, `branches` contributes `address_ar/en`.
5. Test plan: cross-branch isolation (a branch manager sees only their branch's orders), shared-card
   behaviour (stamp in A, redeem in B), and a receipt from each branch carrying its own address.

**Awaiting:** «مشترك» or «لكل فرع» — one word, and this becomes a migration + two routes away.
