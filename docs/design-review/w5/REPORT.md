# Phase 5 — Super-admin (5 screens)

> `docs/appllama-design-bar-plan.md` §8. Functional spec run live; visuals from a local dev build
> with a temporary super-admin fixture (deleted after the run).

## Functional coverage — 6/6 passing

`e2e/super-admin.spec.ts` (seeded normal user + seeded super-admin):

1. A non-admin is bounced from every super-admin route (never lands on `/super-admin`).
2. A non-admin is rejected by every super-admin **API** action.
3. Renew + deactivate work and write the expected audit rows.
4. Analytics renders for a super-admin, refused for a non-admin.
5. Impersonation: start → banner → audit row → end restores the session.
6. Create → archive (soft) → staff blocked at `/store-unavailable` → hard delete behind the
   name confirmation, with audit rows.

## Defect found and fixed

**F-W5-1 — `/super-admin/analytics` overflowed 126px at 390px.**
The 14-day revenue chart rendered «1 ديسمبر» under each bar: 14 columns × ~40px of label against a
324px row, so the whole document grew to 516px and every page could be dragged sideways.
Diagnosis was measured, not guessed (`scrollWidth − clientWidth` plus a per-element sweep):
`div.flex.h-32` reported `w=324 sw=483`.
Fix (`src/app/super-admin/analytics/page.tsx`): each column now carries the **day number** only
(the full date stays in the bar's `title` and in the summary line), and the column is `min-w-0` so
it can shrink. Verified: overflow **0** at 320 / 390 / 1280 on all five routes.

**F-W5-2 — the hard-delete test asserted an outdated contract.**
The endpoint correctly enforces a 30-day retention window after archiving (`409`
«قبل مرور 30 يومًا»), but the spec archived and hard-deleted in the same second. The fixture is now
backdated 31 days before the delete, so the test proves the retention rule instead of fighting it.

## Durable gate added

The five super-admin screens had **no viewport assertion anywhere**. A new test in
`super-admin.spec.ts` loads subscriptions / audit / users / analytics at **320, 390 and 1280** and
fails on any horizontal overflow and on a non-RTL document. (It is expected to fail against a
deployment that predates the fix — that is how the gate was proven.)

## Visual review

Subscriptions, audit, users and analytics were captured at 390 and 1280: cards, dense tables and
the audit log all stay inside the viewport, the table scrolls inside its own card, and the
analytics bars now fit with day numbers.
