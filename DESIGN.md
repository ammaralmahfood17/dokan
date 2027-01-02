---
version: alpha
name: Dokan
description: >-
  The design language of Dokan — a QR-ordering and POS product for tea carts,
  food trucks and small cafés in Bahrain. Cool fog surfaces, one near-black ink
  for text, and a single pomegranate accent for every action, focus and selection.
  Arabic-first and RTL-native, built for one-handed use on low-end phones.

colors:
  primary: "#B4234A"
  primary-hover: "#981D3E"
  primary-tint: "#FBEAEF"
  accent: "#B4234A"
  accent-tint: "#FBEAEF"
  canvas: "#F4F5F7"
  surface: "#FFFFFF"
  surface-sunken: "#ECEEF2"
  ink: "#17191F"
  text: "#17191F"
  text-secondary: "#5C6270"
  text-muted: "#5C6270"
  border: "#E6E8EC"
  border-strong: "#C9CDD5"
  border-control: "#767B74"
  success: "#17734A"
  success-tint: "#E8F3EC"
  warn: "#8A5300"
  warn-tint: "#FAF1DF"
  danger: "#B93815"
  danger-tint: "#FBEAE8"
  info: "#0369A1"
  info-tint: "#F0F9FF"

typography:
  display:
    fontFamily: "Alexandria, IBM Plex Sans Arabic, ui-sans-serif, system-ui, sans-serif"
    fontSize: 56px
    fontWeight: 700
    lineHeight: 1.25
  h1:
    fontFamily: "Alexandria, IBM Plex Sans Arabic, ui-sans-serif, system-ui, sans-serif"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 1.3
  h2:
    fontFamily: "Alexandria, IBM Plex Sans Arabic, ui-sans-serif, system-ui, sans-serif"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 1.35
  h3:
    fontFamily: "Alexandria, IBM Plex Sans Arabic, ui-sans-serif, system-ui, sans-serif"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: "IBM Plex Sans Arabic, ui-sans-serif, system-ui, sans-serif"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.7
  small:
    fontFamily: "IBM Plex Sans Arabic, ui-sans-serif, system-ui, sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "IBM Plex Sans Arabic, ui-sans-serif, system-ui, sans-serif"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.5
  caption:
    fontFamily: "IBM Plex Sans Arabic, ui-sans-serif, system-ui, sans-serif"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.5

rounded:
  xs: 4px
  sm: 8px
  md: 14px
  lg: 18px
  xl: 24px
  full: 999px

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
    rounded: "{rounded.md}"
    padding: 12px
    height: 48px
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "#FFFFFF"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.primary}"
    rounded: "{rounded.md}"
    padding: 12px
    height: 48px
  button-ghost:
    textColor: "{colors.primary}"
    rounded: "{rounded.md}"
    padding: 12px
    height: 48px
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: 12px
    height: 48px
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
    backgroundColor: "{colors.accent-tint}"
    textColor: "{colors.accent}"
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

**The idea in one line:** a calm interface, one pomegranate for action, focus and selection.
Every element either answers a question or performs an action.

This file is the agent-readable spec. The canonical Arabic document is
[`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md); the token values below are read from
`src/app/globals.css` (`@theme`). If the two ever disagree, `globals.css` wins.

## Overview

Dokan is used behind a counter, on a phone, often on a weak connection and in a
hurry. The interface is therefore dense with information but quiet in presentation:
cool fog (`#F4F5F7`), white surfaces, hairline borders, and near-black text. The
only strong colour is functional — success green, warning amber, danger red, info blue.

The brand's most important rule is restraint: **one pomegranate button per screen**.
Colour is meaning, never decoration. A second filled button on one screen is a bug,
not a style choice.

The product has three audiences with the same vocabulary:

- **Customer** (QR menu): large type, thumb-reachable actions, no login.
- **Staff** (POS, kitchen, tables): 48px+ targets, status colour **plus** a word.
- **Owner** (dashboard): calm cards, one primary action, numbers aligned.

## Colors

- **Ink — `#17191F`:** all body text and the store mark. It is the only neutral
  that may fill a large area.
- **Pomegranate — `#B4234A`:** the one filled action per screen, the focus ring,
  links, selection and the «جديد» badge.
- **Canvas — `#F4F5F7`:** the cool fog page background. Never pure white.
- **Surface — `#FFFFFF`:** cards, sheets, inputs. A card is a white rectangle on
  fog, separated by a 1px hairline — not by a shadow.
- **Surface sunken — `#ECEEF2`:** header bars, secondary zones, pressed rows.
- **Semantic:** success `#17734A` (ready, paid), warn `#8A5300` (preparing, expiring),
  danger `#B93815` (cancelled, error), info `#0369A1` (neutral notices).
  Every semantic colour ships with a text label; colour alone never carries meaning.
- **Borders:** `#E6E8EC` is a divider; `#C9CDD5` is a strong
  boundary; form controls use `#767B74` to clear the 3:1 non-text contrast floor.

## Typography

Two self-hosted families (identity 2026-12-21), both SIL OFL 1.1 and variable
100–900: **Alexandria** is the display face — headings, the brand word, order
numbers, KPI figures; **IBM Plex Sans Arabic** is body, UI and prices.
Weights are limited to **400 / 600 / 700**.
No negative letter-spacing on Arabic — the script connects, and tracking breaks it.

Fluid scale — every step is `clamp(min, rem + vi, max)` in `src/app/globals.css`
(guard: `src/lib/type-scale.test.ts`, and `design-tokens.test.ts` compares this list to
the tokens):

- **Display** 40→56 / 1.2, 700 — landing hero only.
- **H1** 22→28 / 1.25 · **H2** 20→26 / 1.3 · **H3** 16→19 / 1.4, 600 — screen, section, card titles.
- **Body** 16→18 / 1.65 — all prose. Customer surfaces never go below 16px.
- **Small** 13→15 / 1.55 — secondary description, table cells.
- **Caption** 13→14 / 1.45 — badges, hints. This is the absolute floor; `check:design`
  fails any smaller text in the dashboard.
- **Label** 13→15 / 1.45, 600 — form labels and navigation.

Numeric values use `tabular-nums` and are wrapped in `<Num>` / `<Money>`, which
isolate the direction. Money is formatted once by `formatMoney` — never by
appending a currency code by hand. BHD always shows three decimals (`1.500 BHD`).

## Layout

- **4px grid:** 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 96.
- **Columns:** landing 1120px, app content 1200px, reading prose 45rem, POS 1440px.
- **Vertical rhythm:** 96px between landing sections on desktop, 64px on phones;
  8–16px inside a component, 24px between components.
- **Touch targets:** ≥48px everywhere; POS and kitchen ≥52px; the kitchen's
  advance button ≥56px.
- **Logical properties only:** `ms/me`, `ps/pe`, `start/end`, `padding-inline`,
  `inset-inline-*`. Physical `left/right/ml/mr` are rejected by `npm run check:rtl`.
- Safe areas: anything fixed to the bottom sits above `--bottom-nav-h` plus
  `env(safe-area-inset-bottom)`.

## Elevation & Depth

Depth is almost flat. Cards have a 1px border and **no shadow**. A shadow is
allowed only on things that float above the page: sheets, modals, dropdowns and
the update banner. The elevation ladder is:

1. Canvas (no border).
2. Card / surface (hairline border, no shadow).
3. Sticky header (hairline bottom border, canvas blur optional).
4. Sheet / modal (shadow + backdrop at 50% black).
5. Toast (shadow, above everything except the modal).

No gradients anywhere in UI surfaces. The only gradient in the product is inside
the Dokan logomark SVG.

## Shapes

- **Radius scale:** 4px badges · 8px small controls · 14px buttons and inputs ·
  18px cards and panels · 24px sheets and modals · full for pills and chips.
- Nothing off-scale. A 12px radius is not a token.
- Pressed buttons scale to `0.98`; nothing else moves on tap.
- Motion is 150–250ms, `ease-out` only, and animates background, border or opacity.
  No bounce, no scroll-reveal. `prefers-reduced-motion` disables it all.

## Components

Source of truth: `src/components/ui`.

- **Button / ButtonLink** — `primary` (pomegranate fill), `secondary` (border), `ghost`.
  Sizes 36/44/52. Loading shows a spinner with `aria-busy` and disables the button.
  One primary button per screen.
- **Input** — label above, 48px tall, strong border, 2px pomegranate focus ring with a
  2px offset. `hint` and `error` are wired to `aria-describedby`; errors set
  `aria-invalid`. Latin-only fields get `dir="ltr"`.
- **SearchInput** — 18px `Search` icon in a `padding-inline-start: 44px` lane; the
  icon never overlaps the text in RTL.
- **Card / StatCard** — 18px radius (`--radius-lg`), 24px padding, label / value / hint.
- **Badge / StatusBadge** — pill; the word is always present. New = pomegranate,
  preparing = warn, ready = success, delivered = neutral, cancelled = danger.
- **FilterChip** — 48px pill; selected is filled primary, with the count inside `Num`.
- **Segmented** — `role="radiogroup"`, used for the POS order type.
- **Switch** — `role="switch"`, 48×28, primary when on, thumb positioned logically.
- **Stepper** — «الخطوة n من m» plus a segmented bar.
- **Modal / Sheet** — focus trap, ESC, `aria-modal`, scroll lock, bottom sheet on
  phones and centred dialog on desktop.
- **PageHeader** — H1 + one-line description + primary action at the logical end.
- **Num / Money** — `Num` is `bdi dir="ltr" tabular-nums`; `Money` prints the value
  and the currency exactly once.

## Do's and Don'ts

**Do**

- Use one pomegranate primary action per screen; focus, links and selection use it too.
- Pair every status colour with its Arabic word.
- Use logical properties and test the mirrored layout.
- Keep every interactive target at least 48px.
- Use `formatMoney` / `Num` for every number and amount.
- Write customer-facing copy in Bahraini Arabic, short and warm («تم الطلب»، «أبشر»).

**Don't**

- Don't fill a button or background with any colour other than the pomegranate primary.
- Don't add a shadow to a static card.
- Don't use gradients, gradient text, emoji as icons, or decorative coloured icon tiles.
- Don't use `ml/mr/pl/pr/left/right/text-left/rounded-l`.
- Don't use negative letter-spacing or text below 12px.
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
- **Line length:** under 80 characters; body line-height 1.7 because Arabic
  diacritics and ascenders need the room.

## Agent Prompt Guide

When asked to build a Dokan screen, start from these facts:

- Canvas `#F4F5F7`, surface `#FFFFFF`, ink `#17191F`, pomegranate `#B4234A` — one filled action per screen.
- Font: Alexandria (display) + IBM Plex Sans Arabic (body); body 16/1.7, H1 32/700, caption floor 12px.
- Buttons: 48px tall, 14px radius; one pomegranate primary per screen.
- Cards: 18px radius, 1px hairline border, no shadow.
- Every status has a word; every amount uses `formatMoney`.
- Build RTL-first: `ms/me/ps/pe`, never `ml/mr/left/right`.
- Phone-first: 48px targets, bottom sheets, sticky action bars.

A ready prompt:

> Build a [screen] for Dokan using the tokens in DESIGN.md. Arabic RTL, Alexandria
> headings + IBM Plex Sans Arabic body, fog canvas #F4F5F7, white cards with hairline
> borders and no shadows. One pomegranate primary button; colour is meaning only.
> 48px touch targets, 15px body, money via `formatMoney`. Use logical properties and
> keep every status labelled.
