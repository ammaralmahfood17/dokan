# Baseline — Dokan UI audit (W0)

Captured **2026-11-01** against a local dev server (`next dev`) reading the live
Supabase project, at 390 / 768 / 1024 / 1440 (RTL, `ar-BH`). The screenshots lived in
`docs/redesign/baseline/` and are no longer versioned (they remain in git history);
`scripts/redesign-baseline.mjs` re-captures them.

## Scope achieved

| Surface | Status |
|---|---|
| `/` landing | ✅ captured, 4 widths |
| `/{store}` store home (`/estikana`) | ✅ captured, 4 widths |
| `/{store}/menu/{table}` | ✅ captured, 4 widths |
| `/login`, `/register` | ✅ captured, 4 widths |
| unknown slug | ✅ captured (rendered 200 «المتجر غير متاح», not 404) |
| dashboard, POS, KDS, orders, products, tables/QR, settings | ⚠️ **blocked** |

**Blocker (authed surfaces):** the dashboard needs a signed-in merchant session.
There is no local Supabase (no Docker on this host) and the only database is the
production project, so W0 could not create a seeded tenant + 15 orders without
writing tenant data to production. The repo's own E2E suite is the sanctioned way
to do that (`E2E_AUTHED_MATRIX=1`), and it is documented as a deliberate,
opt-in write against production. It was not run in this pass. Workaround used:
route-level audit of the authed screens by reading the components, and visual
verification of each screen after its wave. Exact blocker recorded here per §9.

## Findings confirmed in the baseline (visible)

- **F1** currency: the baseline showed `0.100 BHD` per card (the double-code bug
  had already been fixed in `utils.ts` before this pass; the new `moneyParts`
  contract now makes a second append impossible).
- **F4** `/{slug}` was an indigo full-bleed hero with a single browse button —
  not the centred store column in §5.
- **N2/N3** menu: 2-column cards, ~55% empty image space, `estikana` (raw slug)
  and `TODAY`/`TABLE-01`-style English in the header, waiter/bill as cramped tabs.
- **N6/N7** indigo (`#7047EB`) painted buttons, add controls, pricing header,
  store hero; feature cards sat in a decorative 3-up grid with tinted icon tiles.
- **N8** `TODAY` pill on the dashboard (read in source), `EN` toggle unlabelled.
- **N12** merchant default brand colour was the platform indigo.
- **N16/N17** footer said «منصة طلبات للمؤسسات الصغيرة» and no JSON-LD existed.
- **N21** update prompt was a top toast («🔄 تحديث متوفر»), over the header.
- **N22** category chips had a one-sided mask and clipped with no hint.
- **F7** `DESIGN_SYSTEM.md` v1.0 described an older palette/scale than the code.

## Extra findings logged in W0

- **N-23** unknown store slugs answer **HTTP 200** with «المتجر غير متاح». It is
  deliberate (graceful UI) but indexable; W3 changes unknown/archived slugs to a
  real 404 and keeps the graceful screen only for suspended subscriptions.
- **N-24** the landing's proof screenshot (`public/demo/menu-480.*`) shows the
  pre-redesign menu (indigo add buttons, grid cards). The asset is regenerated in
  W3 from the new menu so the proof matches the product.
- **N-25** menu header wrapped the store name with `truncate`, so a long Arabic
  name became an ellipsis; §5 requires two lines maximum and no truncation.

## Method

`scripts/redesign-baseline.mjs` captures full-page screenshots, HTTP status,
horizontal overflow (`scrollWidth - clientWidth`), and console errors for every
public route at the four widths. All public routes measured **0px overflow** and
**0 console errors** before the redesign.
