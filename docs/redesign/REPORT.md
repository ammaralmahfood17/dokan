# Dokan — UI Redesign v2.0 · Report

Branch: `redesign/v2` (never `master`; production auto-deploys from master).
Spec: `docs/redesign/IMPLEMENTATION-RULES.md` + the owner's execution prompt.

## Decisions taken (defaults from §9, not re-asked)

| ID | Decision |
|---|---|
| D1 | WhatsApp stays the primary CTA; «أنشئ حسابك بنفسك» → `/register` is a secondary text link. |
| D2 | Merchant default brand colour is now `#1F2320`; 8 presets incl. indigo `#4F46E5`; free hex retained. |
| D3 | Currency renders as `BHD` after the number, once, through `Money` / `moneyParts`. |
| D4 | Arabic, light Gulf tone; spelling list enforced by `npm run check:design`. |
| D5 | Menus without images use compact rows; a 72px thumbnail appears only when an image exists. |
| D6 | KDS stays light and high-contrast, tablet-landscape columns. |
| D7 | Fixed lockup «دكان — إدارة المطاعم والمقاهي», JSON-LD, no domain change. |
| D8 | Dark mode out of scope. |
| D9 | Auth configuration untouched; the password hint states the real minimum. |
| D10 | Wave sub-branches were collapsed into sequential `redesign(wN)` commits on `redesign/v2`: the tree is a single deployable unit and no wave may merge without the previous one's gates. PRs are opened from `redesign/v2`, not one per wave. |

## W0 — Baseline & audit

- `docs/redesign/BASELINE.md` (its screenshots are no longer versioned; re-capture with `scripts/redesign-baseline.mjs`).
- Public routes: 0px horizontal overflow, 0 console errors at 390/768/1024/1440.
- Authed surfaces could not be seeded (no local Docker, production is the only DB);
  blocker and workaround recorded in BASELINE.md. W0 extra findings N-23…N-25.

## W1 — Critical fixes

| Finding | Result |
|---|---|
| F1 currency duplicated | `moneyParts` is the single source; `formatMoney` builds «1.500 BHD» once. Vitest covers 0, 1.5, 1234.567, negative, SAR/JPY. |
| F2 bidi counters | `Num` (bdi + tabular-nums) used for cart counts, quantities, note counters, checklist progress. |
| F3 search icon / date | `SearchInput` (44px inline-start gutter) and `DateField` (DD/MM/YYYY + CalendarDays, native input overlaid). |
| F4 store home | `/{slug}` is a centred store column; unknown/archived slug is a real 404, suspended subscription keeps the graceful screen. |
| F5 update toast | `UpdateBanner` bottom-anchored above `--dk-bottom-offset`, auto-dismiss 6s, copy «نسخة جديدة من دكان جاهزة». |
| N4 cart bar overlap | Menu page reserves `pb-32`; cart bar publishes its height as `--dk-bottom-offset`. |
| N21 copy | Implemented with the banner. |

## W2 — Foundation

- Token file (`globals.css`): ink `#1F2320` primary, indigo `#4F46E5` accent only,
  neutral selected background, new semantic tints, 16px/1.7 body,
  Display 56/40 · H1 32 · H2 24 · H3 18 · Small 14 · Caption 12, weights 400/600/700.
- Buttons 36/44/52 with `scale(.98)` press; inputs 44px/16px; cards border-only;
  landing gradient wash and negative tracking deleted.
- Primitives added: `Money`, `Num`, `SearchInput`, `DateField`, `Badge`/`StatusBadge`,
  `FilterChip`, `Segmented`, `Switch`, `Stepper`, `ChecklistProgress`, `Card`/`StatCard`,
  `PageHeader`, `AuthShell`, `UpdateBanner`.
- `DESIGN_SYSTEM.md` rewritten as v2.0; `AGENTS.md` gained a binding design-system section;
  `npm run check:design` gates hex colours, gradients, physical direction classes,
  negative tracking, emoji, English leaks and manual currency concatenation.

## W3 — Customer-facing

- **Landing** rebuilt: 72px header, 2-col hero (Display, `text-wrap:balance`),
  one phone proof shot (regenerated from the live menu), 3 numbered steps,
  4 feature rows (not cards), one plan 7 د.ب/شهريًا, FAQ `<details>`,
  footer «منصة إدارة المطاعم والمقاهي», Organization + SoftwareApplication JSON-LD.
- **Store home**: centred column, ink store mark, table list behind «أنا جالس على طاولة».
- **Menu**: list rows, optional 72px thumbnail, `Money`, 44px add control,
  store name on two lines (no truncation), «طاولة 1», language toggle in the header,
  «خدمة الطاولة» bottom sheet, sticky category chips with two-sided edge fade,
  ink cart bar and `pb-32` clearance.
- Meta title/description now keyword-bearing (مطاعم، مقاهي، QR، البحرين).

## W4 — Auth & onboarding

- Login/Register/Reset/Update-password on `AuthShell` (ink mark, centred 400px card);
  email `dir=ltr`, password Eye/EyeOff, `btn-lg block` primary, footer swap-link.
- Onboarding re-skinned with `Stepper` (step/total), the existing live link + menu
  preview kept; step 2 gains three shorter slug suggestions and 8 brand-colour
  presets (neutral `#1F2320` default incl. indigo) beside the free hex input (N12/N13).
- `DEFAULT_PRIMARY_COLOR` → `#1F2320` (single source in `lib/types.ts`); the
  super-admin create-project route, manifest theme and `global-error` accent follow.

## W5 — Owner shell & dashboard

- `AppSidebar` (right 240px @ ≥1024, ink active item, store switcher) + `AppBar`
  64px + bottom nav (max 5) + drawer below; role filtering and sign-out preserved.
- Dashboard: greeting without emoji, «اليوم · HH:MM» Bahrain pill, 2×2 `StatCard`
  grid (`Money`/`Num`, «0 من 0», «أضف أول طاولة»), setup checklist with
  `ChecklistProgress`; charts/tables keep the neutral palette.

## W6 — Operations (POS / KDS / Orders)

- Orders: `PageHeader` + compact «مبيعات اليوم» `StatCard`, `DateField`, اليوم/أمس
  chips, `SearchInput`, scrollable status chip row with counts in `Num`, `StatusBadge`
  rows, detail sheet (realtime + paging preserved).
- POS: `Segmented` order type, two panes @ ≥768 (products | sticky cart), the phone
  cart bar is **neutral/disabled when empty** and ink when items exist (N9), confirm
  actions ≥52px; all POST `/api/pos/order` logic untouched.
- KDS: three stage columns, order no. + table at ≥20px, items ≥18px with `Num`
  quantities, timer with Clock icon and warning/danger thresholds + text, one ≥56px
  advance action, connection dot + «متصل مباشر», Volume2/VolumeX + test, per-column
  empty state with `Radio`, single chime + title flash (no loop); emoji removed.

## W7 — Management screens

- Products: `PageHeader` with primary «منتج جديد», secondary «تصنيف جديد»,
  icon-button «تحديد عدّة منتجات» (N11); `SearchInput`; rows with optional thumbnail,
  `Money` price, availability `Switch`; empty state «أضف أول منتج ويظهر للعملاء».
- Settings: grouped bordered sections (الاشتراك، الإشعارات، المتجر), `Switch` for
  push/Telegram, subscription end date in Latin numerals, renewal contact.
- Tables/QR: list rows + floor plan kept, «طاولة جديدة» primary, print sheet now
  carries «امسح واطلب» and the table label (A6/A5 `@media print`).
- System pages (404/error/offline) in the same shell language; store-unavailable and
  subscription-expired use Lucide icons.

## W8 — Quality & handover

- `tsc --noEmit`, `eslint --max-warnings 0`, 555 vitest tests, `npm run build`,
  `check:design` (0 violations) and `check:rtl` all green.
- axe (local): 0 serious/critical on `/`, `/login`, `/register` and the menu at
  phone/tablet/desktop.
- Guard tests (`design-tokens`, `design-system-doc`, `scale-tokens`) updated to the
  v2.0 contract; the retired-violet default became ink.
- Landing proof screenshot regenerated from the live redesigned menu.
