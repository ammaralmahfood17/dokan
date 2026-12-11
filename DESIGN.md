---
version: alpha
name: Dokan
description: >-
  The design language of Dokan — a QR-ordering and POS product for tea carts,
  food trucks and small cafés in Bahrain.  Built on the Salla identity (verified tokens from
  docs.salla.dev): teal #004d5b for every action and line of text, mint #73fcd7
  for every surface that needs emphasis, on a plain #f8f8f8 canvas — with
  IBM Plex Sans Arabic (OFL) — the licensed Ping AR + LT stays out until Salla's licence
  is confirmed. Arabic-first and RTL-native, built for one-handed use on
  low-end phones.

colors:
  primary: "#004d5b"
  primary-hover: "#00414d"
  primary-tint: "rgba(0, 77, 91, 0.06)"
  accent: "#004d5b"
  accent-tint: "#e7fdf7"
  canvas: "#f8f8f8"
  surface: "#FFFFFF"
  surface-sunken: "#f1f3f4"
  surface-mint: "#73fcd7"
  surface-mint-soft: "#e7fdf7"
  secondary: "#73fcd7"
  ink: "#004d5b"
  text: "#004d5b"
  text-secondary: "#40606A"
  text-muted: "#4F6B70"
  border: "rgba(0, 77, 91, 0.10)"
  border-strong: "rgba(0, 77, 91, 0.20)"
  border-control: "#527A80"
  success: "#0B6B3A"
  success-fill: "#00b259"
  success-tint: "#E6F8EF"
  warn: "#8A5A12"
  warn-tint: "#FAF1DF"
  danger: "#B3202A"
  danger-fill: "#f5434a"
  danger-tint: "#FDECEC"
  info: "#0369A1"
  info-tint: "#F0F9FF"

typography:
  display:
    fontFamily: "IBM Plex Sans Arabic, Almarai, ui-sans-serif, system-ui, sans-serif"
    fontSize: 48px
    fontWeight: 700
    lineHeight: 1.2
  h1:
    fontFamily: "IBM Plex Sans Arabic, Almarai, ui-sans-serif, system-ui, sans-serif"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 1.3
  h2:
    fontFamily: "IBM Plex Sans Arabic, Almarai, ui-sans-serif, system-ui, sans-serif"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 1.3
  h3:
    fontFamily: "IBM Plex Sans Arabic, Almarai, ui-sans-serif, system-ui, sans-serif"
    fontSize: 18px
    fontWeight: 700
    lineHeight: 1.4
  body:
    fontFamily: "IBM Plex Sans Arabic, Almarai, ui-sans-serif, system-ui, sans-serif"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
  small:
    fontFamily: "IBM Plex Sans Arabic, Almarai, ui-sans-serif, system-ui, sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "IBM Plex Sans Arabic, Almarai, ui-sans-serif, system-ui, sans-serif"
    fontSize: 14px
    fontWeight: 700
    lineHeight: 1.45
  caption:
    fontFamily: "IBM Plex Sans Arabic, Almarai, ui-sans-serif, system-ui, sans-serif"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.45

rounded:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 20px
  xl: 24px

spacing:
  "2xs": 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 24px
  xl: 32px
  "2xl": 48px
  "3xl": 64px
  "4xl": 96px

components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#FFFFFF"
    rounded: "{rounded.sm}"
    padding: 12px
    height: 46px
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "#FFFFFF"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.primary}"
    rounded: "{rounded.sm}"
    padding: 12px
    height: 46px
  button-ghost:
    textColor: "{colors.primary}"
    rounded: "{rounded.sm}"
    padding: 12px
    height: 46px
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.sm}"
    padding: 12px
    height: 44px
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.lg}"
    padding: 24px
  modal:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.xl}"
    padding: 24px
  badge-new:
    backgroundColor: "{colors.surface-mint}"
    textColor: "{colors.primary}"
    rounded: "{rounded.sm}"
    padding: 4px
  badge-preparing:
    backgroundColor: "{colors.warn-tint}"
    textColor: "{colors.warn}"
    rounded: "{rounded.sm}"
    padding: 4px
  badge-ready:
    backgroundColor: "{colors.success-tint}"
    textColor: "{colors.success}"
    rounded: "{rounded.sm}"
    padding: 4px
  badge-cancelled:
    backgroundColor: "{colors.danger-tint}"
    textColor: "{colors.danger}"
    rounded: "{rounded.sm}"
    padding: 4px
  nav-active:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.primary}"
    rounded: "{rounded.md}"
    padding: 8px
  badge-info:
    backgroundColor: "{colors.info-tint}"
    textColor: "{colors.info}"
    rounded: "{rounded.sm}"
    padding: 4px
  screen:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.text}"
    padding: 24px
  table-header:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.text-secondary}"
    padding: 12px
  wordmark:
    textColor: "{colors.ink}"
    typography: "{typography.h3}"
  hint:
    textColor: "{colors.text-secondary}"
    typography: "{typography.caption}"
  empty-state:
    textColor: "{colors.text-muted}"
    typography: "{typography.body}"
    padding: 32px
---

# Dokan

**The idea in one line:** the Salla identity — two colours, teal for action and
mint for surface — applied to a counter-side product. Every element either answers
a question or performs an action.

This file is the agent-readable spec. The canonical Arabic document is
[`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md); the token values below are read from
`src/app/globals.css` (`@theme`). If the two ever disagree, `globals.css` wins.

## Overview

Dokan is used behind a counter, on a phone, often on a weak connection and in a
hurry. The interface is therefore dense with information but quiet in presentation:
a plain grey canvas (`#f8f8f8`), white surfaces, hairline borders tinted with the
brand teal, and deep-teal text. The only other hues are functional — success green,
warning amber, danger red, info blue.

The brand's most important rule is restraint: **teal is the action colour**. Mint
(`#73fcd7`) is a surface, never an ink: it measures 1.26:1 on white, so it may fill
hero panels, selected rows and the «جديد» badge, and it may never carry text on a
white background. A second filled button on one screen is a bug, not a style choice.

The product has three audiences with the same vocabulary:

- **Customer** (QR menu): large type, thumb-reachable actions, no login.
- **Staff** (POS, kitchen, tables): 44px+ targets, status colour **plus** a word.
- **Owner** (dashboard): calm cards, one primary action, numbers aligned.

## Colors

- **Teal — `#004d5b`:** the primary button, the store mark, active navigation, and
  all body text. It is the only colour that may fill a large area. Contrast 10.06:1
  on white, 9.28:1 on the canvas, 8.72:1 on mint.
- **Mint — `#73fcd7`:** the brand surface. Hero panels, highlight cards, the «جديد»
  badge fill. Never text, never a button fill.
- **Canvas — `#f8f8f8`:** Salla's plain page grey. Never pure white for a full-page surface.
- **Surface — `#FFFFFF`:** cards, sheets, inputs. A card is a white rectangle on the
  canvas, separated by a 1px hairline — not by a shadow.
- **Surface sunken — `#f1f3f4`:** header bars, secondary zones, pressed rows.
- **Accent — `#004d5b`:** the same teal; the indigo role was retired into it. Focus ring, links, selection. Never a filled primary
  button, never a background wash.
- **Semantic:** success `#1F7A4D` (ready, paid), warn `#8A5A12` (preparing, expiring),
  danger `#C2362B` (cancelled, error), info `#0369A1` (neutral notices).
  Every semantic colour ships with a text label; colour alone never carries meaning.
- **Borders:** `rgba(0,73,86,0.10)` is a divider; `rgba(0,73,86,0.20)` is a strong
  boundary; form controls use `#527A80` to clear the 3:1 non-text contrast floor.

## Typography

One family for the entire product: **IBM Plex Sans Arabic** (SIL OFL 1.1, two
weights 400 and 700, Arabic + Latin subsets, subset for the web). Salla's own
«Ping AR + LT» is proprietary: its licence could not be confirmed, so it stays out
of the product and Plex — the documented fallback — ships instead. Declare ONLY 400 and 700: the font-weight gate fails 300/500/600/800/900,
because the browser silently rounds them and the hierarchy lies. No negative letter-spacing on Arabic —
the script connects, and tracking breaks it.

- **Display** 48px/1.2 (30px on phones) — landing hero only.
- **H1** 32/1.3 (24 on phones) · **H2** 24/1.3 (20) · **H3** 18/1.4 — screen,
  section, card titles.
- **Stat** 28/700 — the big numbers, same face as the headings.
- **Body** 16/1.5 — all prose. Customer surfaces never go below 16px.
- **Small** 14/1.45 — secondary description, table cells.
- **Caption** 12/1.45 — badges, hints. This is the absolute floor; `check:design`
  fails any smaller text in the dashboard.
- **Label** 14/700 — form labels and navigation.

Numeric values use `tabular-nums` and are wrapped in `<Num>` / `<Money>`, which
isolate the direction. Money is formatted once by `formatMoney` — never by
appending a currency code by hand. BHD always shows three decimals (`1.500 BHD`).

## Layout

- **4px grid:** 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 96.
- **Columns:** landing 1120px, app content 1200px, reading prose 45rem, POS 1440px.
- **Vertical rhythm:** 96px between landing sections on desktop, 64px on phones;
  8–16px inside a component, 24px between components.
- **Touch targets:** ≥44px everywhere; POS and kitchen ≥52px; the kitchen's
  advance button ≥56px.
- **Logical properties only:** `ms/me`, `ps/pe`, `start/end`, `padding-inline`,
  `inset-inline-*`. Physical `left/right/ml/mr` are rejected by `npm run check:rtl`.
- Safe areas: anything fixed to the bottom sits above `--bottom-nav-h` plus
  `env(safe-area-inset-bottom)`.

## Elevation & Depth

Depth is almost flat. Cards have a 1px border and **no shadow**. A shadow is
allowed only on things that float above the page: sheets, modals, dropdowns and
the update banner. Shadows are tinted with the brand teal (`0 5px 24px
rgba(0,73,86,.08)`) rather than black, so depth reads as part of the palette. The
elevation ladder is:

1. Canvas (no border).
2. Card / surface (hairline border, no shadow).
3. Sticky header (hairline bottom border, canvas blur optional).
4. Sheet / modal (shadow + backdrop at 50% black).
5. Toast (shadow, above everything except the modal).

No gradients anywhere in UI surfaces. The only gradient in the product is inside
the Dokan logomark SVG.

## Shapes

- **Radius scale:** 4px badges · 8px buttons and inputs · 12px chips and small
  cards · 20px cards and panels · 24px sheets and modals · full for pills.
- Nothing off-scale. A 10px or 14px radius is not a token any more.
- Pressed buttons scale to `0.98`; nothing else moves on tap.
- Motion is 150–250ms, `ease-out` only, and animates background, border or opacity.
  No bounce, no scroll-reveal. `prefers-reduced-motion` disables it all.

## Components

Source of truth: `src/components/ui`.

- **Button / ButtonLink** — `primary` (teal), `secondary` (border), `ghost`.
  Sizes 36/46/52. Loading shows a spinner with `aria-busy` and disables the button.
  One primary button per screen.
- **Input** — label above, 44px tall, strong border, 2px accent focus ring with a
  2px offset. `hint` and `error` are wired to `aria-describedby`; errors set
  `aria-invalid`. Latin-only fields get `dir="ltr"`.
- **SearchInput** — 18px `Search` icon in a `padding-inline-start: 44px` lane; the
  icon never overlaps the text in RTL.
- **Card / StatCard** — 20px radius, 24px padding, label / value / hint.
- **Badge / StatusBadge** — pill; the word is always present. New = mint fill with
  teal text, preparing = warn, ready = success, delivered = neutral, cancelled =
  danger.
- **FilterChip** — 44px pill; selected is filled teal, with the count inside `Num`.
- **Segmented** — `role="radiogroup"`, used for the POS order type.
- **Switch** — `role="switch"`, 48×28, teal when on, thumb positioned logically.
- **Stepper** — «الخطوة n من m» plus a segmented bar.
- **Modal / Sheet** — focus trap, ESC, `aria-modal`, scroll lock, bottom sheet on
  phones and centred dialog on desktop.
- **PageHeader** — H1 + one-line description + primary action at the logical end.
- **Num / Money** — `Num` is `bdi dir="ltr" tabular-nums`; `Money` prints the value
  and the currency exactly once.

## Do's and Don'ts

**Do**

- Use teal for the primary action and keep the same `#004d5b` for focus, links and
  selection.
- Use mint as a surface only, and always with teal text on it.
- Pair every status colour with its Arabic word.
- Use logical properties and test the mirrored layout.
- Keep every interactive target at least 44px.
- Use `formatMoney` / `Num` for every number and amount.
- Write customer-facing copy in Bahraini Arabic, short and warm («تم الطلب»، «أبشر»).

**Don't**

- Don't set mint as a text colour or a button fill.
- Don't add a shadow to a static card.
- Don't use gradients, gradient text, emoji as icons, or decorative coloured icon tiles.
- Don't use `ml/mr/pl/pr/left/right/text-left/rounded-l`.
- Don't use negative letter-spacing or text below 12px.
- Don't request a weight the product does not ship (300, 500, 600, 800, 900) — `check:design` fails it.
- Don't show a raw slug to a customer.
- Don't mix English UI labels into the Arabic interface (`TODAY`, `TABLE-01`, bare `EN`).
- Don't hard-code a hex outside `globals.css` (documented exceptions: Telegram brand
  blue in the link section, the printed QR sheet, `global-error.tsx`, the logomark).

## Responsive Behavior

- Breakpoints follow Tailwind defaults; the product is designed phone-first.
- Dashboard: one column under 768px, sidebar collapses to a 5-item bottom bar; the
  bottom bar respects safe-area insets.
- POS: two panes above 1024px (grid + cart), a bottom cart bar below.
- Kitchen: cards stack; the advance action becomes a full-width 56px button.
- Customer menu: sticky category chips, sticky cart bar, 16px minimum text.
- Tables: cards become a 2-column grid from 640px and 3 columns from 1024px.

## Arabic & RTL

- **Direction:** `<html dir="rtl" lang="ar">`. Logical properties only; the build
  runs `npm run check:rtl` and fails on physical direction.
- **Mirroring:** directional icons (arrows, back, chevrons) mirror; search, cart,
  clock and check do not.
- **Numbers:** Latin digits always, isolated with `bdi dir="ltr"`; currency after
  the value with a non-breaking space.
- **Wording:** Bahraini dialect for customers and staff («شنو تبي؟»، «هالحين»،
  «تم الطلب»), never stiff MSA («يرجى التكرم»). Errors are friendly but exact.
- **Line length:** under 80 characters; body line-height 1.5 — Plex's ascenders
  and dots sit inside that without clipping, and Salla's own Arabic uses 1.4.

## Agent Prompt Guide

When asked to build a Dokan screen, start from these facts:

- Canvas `#f8f8f8`, surface `#FFFFFF`, teal `#004d5b` for text and primary actions,
  mint `#CFF7EE` for highlight surfaces only, accent `#00697A` only for focus.
- Font: IBM Plex Sans Arabic; body 16/1.5, H1 48/700, H2 36/700, stats 36/700, caption floor 12px.
- Buttons: 46px tall, 8px radius; one teal primary per screen.
- Cards: 20px radius, 1px hairline border, no shadow.
- Every status has a word; every amount uses `formatMoney`.
- Build RTL-first: `ms/me/ps/pe`, never `ml/mr/left/right`.
- Phone-first: 44px targets, bottom sheets, sticky action bars.

A ready prompt:

> Build a [screen] for Dokan using the tokens in DESIGN.md. Arabic RTL, IBM Plex Sans Arabic,
> canvas #F7FBFA, white cards with teal-tinted hairline borders and no shadows.
> One teal #004956 primary button; mint #CFF7EE only as a surface; accent #00697A
> only for focus. 44px touch targets, 16px body, money via `formatMoney`. Use
> logical properties and keep every status labelled.
