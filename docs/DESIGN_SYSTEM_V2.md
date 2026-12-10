# Dokan Design System — v2

> Status: **SUPERSEDED (2026-12-11)** by the Salla identity — see `DESIGN_SYSTEM.md` v3.1, ADR 0008 and
> `DESIGN.md`. The palette below (ink `#1F2320` + violet `#4F46E5`), the Noto type scale and the
> warm canvas `#FAF9F6` are retired; what survives from this document is the reasoning (the two-
> audience split, the flat elevation, the status-carrying-a-word rule), not the values.
> Kept for history: it was shipped 2026-10-29 in `e1782ab` + `ac23227`.

---

## 1. UI Overview

Dokan is a **restaurant operating system** with two audiences and two moods. The customer scans a
QR and orders from a phone — that surface must be fast, legible, and impossible to mis-tap under
café lighting. The merchant runs a floor during a rush — that surface must answer «وش الآن؟» in one
glance, never force a decision through decoration.

The system is **neutral-first**: warm off-white surfaces, one violet accent reserved for *action and
selection only*, and a single typeface. Every color that isn't signal is neutral. Every element
exists to answer a question or commit an action. Nothing is expressive.

**Primary actions:** customer → *add to cart, submit order*; staff → *see live tickets, accept,
deliver, collect*.

## 2. Layout Architecture

**Customer menu (mobile-first, RTL):**
- One centered column — `.menu-shell` is the single width source (480px → 760px @768 → 960px @1024).
- Stack: sticky header → category pills (sticky) → product grid (3-col at lg) → fixed cart bar above
  the bottom nav.
- The cart is a fixed affordance; the header is a *height contract* (every chrome line `truncate`d so
  a font swap can't shift the page).

**Dashboard (counter tablet + desktop):**
- Column shell → full-width banner → one row `(sidebar + content)`.
- Content width: `.page` = 1120px (the enterprise reading column); `.page-wide` = 1440px (POS only).
- Every screen opens with one `PageHeader` (single `h1` + subtitle + a trailing action slot), then
  `section-title` groups, then cards.

**Grid & rhythm:** 12-column, 24px gutters, sections stacked on the 4px scale. Cards sit in a 2-col
grid at `lg`, one column below.

## 3. Typography System

**One family, six roles — nothing else.** Noto Sans Arabic (variable, self-hosted, OFL). Arabic needs
a taller body line (1.65) for diacritics; **no negative letter-spacing ever**.

| Role | Size | Weight | Line-height | Use |
|---|---|---|---|---|
| Display | 64px | 800 | 1.25 | numbers, hero, KPI art — not prose |
| H1 | 28px | 700 | 1.3 | page title (the only one) |
| H2 | 20px | 700 | 1.35 | card/section head |
| Body | 16px (fluid 15–16) | 400 | 1.65 | reading text |
| Label | 13px | 600 | 1.5 | field labels, nav, buttons |
| Caption | 12px | 400 | 1.5 | the floor — nothing smaller |

**Rules:** 26px tabular numerals for KPI values (numbers, not prose). 18px glyphs inside fixed
40/44px boxes. Weight 800 is *display-only*; emphasis inside body is 500, never bold-on-bold. All
money and quantities render **tabular + `formatMoney` isolate** (number-first, direction-proof).

## 4. Color System

**Neutral-first, warm.** The ramp is one temperature: warm ink `#1F2320`, warm off-white `#FAF9F6`,
and — since 2026-10-29 — warm low-emphasis neutrals where a cool slate used to sit.

| Token | Value | Role |
|---|---|---|
| `--color-text` | `#1F2320` | primary ink |
| `--color-text-secondary` | `#6B6F68` | description, detail |
| `--color-text-muted` | `#6E6B5F` | hints — **was cool slate `#64748B`** |
| `--color-bg` | `#FAF9F6` | page background |
| `--color-surface` | `#FFFFFF` | cards |
| `--color-surface-sunken` | `#F5F3EA` | recessed — **was cool slate `#F1F5F9`** |
| `--color-border` / `-strong` | `rgba(20,20,15,.08)` / `.14` | hairline dividers |
| `--color-border-control` | `#767B74` | control boundaries (3:1) |

**The refinement (X-03, fixed):** both cool-slate neutrals were warmed onto the ramp.
- `#64748B` → `#6E6B5F` — white 4.76→**5.34**, bg **5.07**.
- `#F1F5F9` → `#F5F3EA` — this *fixes the formerly-banned pair*: muted-on-sunken was **4.34:1
  (fail)**, is now **4.81:1 (pass)**. `#F5F3EA` was chosen over a lighter warm because it is the
  value that keeps `text-secondary` on sunken ≥ 4.5 (**4.61**); any lighter warm broke that pair.

**Accent — one, functional only.** Violet `#7047EB` (hover `#6034DC`, active `#4E27BC`,
tint `#F1ECFE`). It marks exactly four things: primary action, active nav, focus ring, selected
state. It never paints a headline, a gradient, or a decoration.

**Functional colors — desaturated, no "game" colors:** Success `#047857`/`#ECFDF5` ·
Warn `#B45309`/`#FEF3E2` · Danger `#B91C1C`/`#FEECEC` · Info `#0369A1`/`#F0F9FF`.

**Elevation via alpha, not color:** 3 levels max — flat, raised (blur ≥16px, opacity ≤0.15),
floating (blur ≥40px, ≤0.2).

## 5. Component Definitions

- **Buttons** — `primary | secondary | ghost | danger`, sizes `sm | md | lg`. Primary = filled
  violet, white text (5.54:1). Secondary = surface + border-control. Ghost = text + tint on hover.
  Danger = `#B91C1C` fill. Semantic ghosts are their own classes (`btn-ghost-danger`,
  `btn-ghost-success`) — never repainted with a color utility. Full state matrix: default / hover /
  active / focus-visible / disabled / loading. `sm` 32px · `md` 40px · `lg` 48px, all ≥44px hit
  under coarse pointer.
- **Inputs** — 44px, 1px border-control, focus ring = 2px violet (never just a border-color change).
  `inputMode`/`maxLength` always set. Label above, hint below, error inline with `role="alert"`.
- **Cards** — `radius-md` (10px), surface white, hairline border, 16px padding. No decorative shadow
  at rest; a card lifts only when it's *interactive* (hover) or *floating* (modal).
- **Navigation** — sidebar grouped by the merchant's day (اليوم · المخزون والمنتجات · المال · النمو),
  active item = violet tint + primary label. Bottom nav on phones (3.5rem + safe-area).
- **One-pill rule** — `FilterPill` owns every chip/category/filter. Filled violet when active,
  `aria-pressed` inside.
- **Overlays** — `Modal` (center, `max-h-[calc(100dvh_-_0.5rem)]`), `Drawer` (bottom sheet,
  body-scroll lock, ESC + backdrop close, focus trap). Z-order fixed: drawer 300 < modal < toast.
- **Status** — `StatusChip` maps DB enums to Arabic; colors are the semantic tints, never raw hex.

## 6. Interaction Notes

- **Motion** — one easing, `cubic-bezier(0.2, 0, 0, 1)` (ease-out only). Fast 150ms (hover/state) ·
  base 200ms (layout) · modal 240ms (overlay). `motion-reduce` disables it.
- **Hover** — a one-step tint/darken, wrapped in `@media (hover:hover)` so it never sticks after a
  tap.
- **Focus** — visible on every control; a control that drops its outline must substitute a ring
  (guarded by test).
- **Feedback** — toasts at `offset=84` (below sticky headers); optimistic writes that **roll back on
  error**; loading = a real state, never a frozen button.

## 7. Spacing & Rhythm

**4px scale, no exceptions:** 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64. 4px only for hairlines. Nothing
lands on 5/7/10/14.

- Page padding 16 → 24 (md) · section gap 24–32 · card padding 16 · card gap 8 (grid) / 16 (stack).
- Alignment is **logical** (`ps/pe`, `start/end`) — the whole app flips in RTL without a single
  physical utility.
- A control's tap target is the control itself (≥44px), never its padded wrapper.

## 8. Design Philosophy — why it works

A restaurant at 19:00 is the worst possible audience for decoration. The system wins because **it
removes decisions**: one font, one accent, one neutral ramp, one pill, one motion curve. Color is
*information* (a violet button is the only violet thing on screen, so it reads instantly);
whitespace is *hierarchy* (the KPI gets 64px and room to breathe; the caption never competes).
Everything is measured — contrast, touch target, fluid type — because in RTL Arabic, a guess that
looks "close enough" is a dot or a diacritic that disappears.

The change this system shipped is small and surgical: **warm the two cool neutrals**
(`#64748B`→`#6E6B5F`, `#F1F5F9`→`#F5F3EA`). It fixes a real AA failure (4.34 → 4.81) and makes the
whole product feel like one hand built it — without touching a component.

## 9. Shape & Label Contract (locked in CI)

Two contracts are now mechanical — a violation fails `npm run check:design`, not review taste.

**Radius — one stated scale, nothing off it:** `xs 4 · sm 6 · md 10 · lg 14 · xl 20 · full (999)`.
- Buttons/controls `md` (10) · cards `md` (10) · panels `lg` (14) · bottom sheets `lg` top · pills `full` · badges `xs` (4).
- **Banned:** any `rounded-[Npx]` outside {4,6,10,14,20}, and any raw Tailwind keyword
  (`rounded-sm|md|lg|xl|2xl|3xl`) — those use Tailwind's defaults (2/6/8/12/16px) and silently
  bypass the tokens. Always use the token utility, e.g. `rounded-[var(--radius-md)]`. (Only the decorative phone bezel on the
  landing hero, `2.25rem`, stays bespoke.)

**Labels — one phrasing per intent.** The canonical set (synonyms fail CI):
- Add to cart → **«أضف إلى السلة»** (not «إضافة للسلة» / «إضافة إلى السلة»)
- Save → **«حفظ»** · Confirm → **«تأكيد»**

Source of truth for the gate: `scripts/check-design-gates.mjs`. Contrast, focus-visible, the
12px type floor and radius ascending are enforced in `src/lib/design-tokens.test.ts`.
