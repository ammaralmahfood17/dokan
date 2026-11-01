# Redesign v2.0 — binding rules for implementation agents

The authoritative product spec is the prompt file at
`/home/ammar/.hermes/cache/documents/native-inputs/e63c6e89bb9201e356d5f8010a7b66e8f25092bc259ef6970875b4f3c5bb4dd9/doc_abf25a42e7c2_hermes-redesign-prompt.md`.
Read §3 and the screen spec for your wave before editing.

## What already exists (do not re-create)

`src/app/globals.css` is the token source. Legacy names now resolve to v2.0:

- `--color-primary` = **ink #1F2320** (buttons, active states)
- `--color-primary-tint` = neutral 6% (selected background)
- `--color-accent` = #4F46E5, `--color-accent-tint` = #EEEDFC (focus ring, links, selected indicator ONLY)
- `--color-ink`, `--color-hover`, semantic `--color-success/warn/danger` + `-tint`
- body = 16px/1.7; utilities `text-display/h1/h2/h3/body/small/label/caption`
- `.btn` 44px (sm 36, lg 52), `.input` 44px/16px, `.card` (no shadow), `.stat-card`

Primitives in `src/components/ui` (import, never fork):
`Money`, `Num`, `SearchInput`, `DateField`, `Badge`/`StatusBadge`, `FilterChip`,
`Segmented`, `Switch`, `Stepper`, `ChecklistProgress`, `Card`/`StatCard`,
`PageHeader`, `AuthShell`, `UpdateBanner`, plus the pre-existing `Button`,
`Modal`, `Sheet`(menu), `EmptyState`, `Toggle`, `StatusChip`, skeletons.

## Non-negotiables

1. **No new colours, sizes, gradients, shadows on cards, emoji, or English labels.**
   Logical direction classes only (`ms/me/ps/pe/start/end/text-start`).
2. Every interactive target ≥ 44px (POS/KDS ≥ 52px primary actions, KDS advance ≥ 56px).
3. Numbers and counters wrapped in `<Num>`; money in `<Money>` (never append a currency by hand).
4. Arabic only in UI. Slug suggestions keep transliteration but no raw slug shown to customers.
5. Preserve ALL behaviour, data fetching, API calls, realtime, auth and error handling.
   This is a UI redesign: do not touch `src/lib/order-pricing.ts`, API routes, schema, RLS.
6. TypeScript strict, zero ESLint errors. Do not run `npm install`, do not push, do not commit.
7. Page header pattern: H1 + one-line description + one primary action at inline end
   (`<PageHeader>`). One primary button per screen.
