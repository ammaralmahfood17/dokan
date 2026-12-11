# ADR 0008 — The identity layer is Salla's, and the typeface is a licensed stand-in

**Status:** accepted (2026-12-11) · **Supersedes:** the face decision in
[ADR 0007](./0007-font-delivery.md#update-2026-12-10--the-face-changed-the-delivery-rules-did-not)
(Noto Sans Arabic → Almarai). ADR 0007's *delivery* rules still govern.

## Context

The owner chose to re-skin Dokan on Salla's identity. Two sources disagree, and the
distinction matters:

- **Verified** — `docs.salla.dev/embedded-sdk/design-guidelines`: primary `#004d5b`,
  secondary `#73fcd7`, success `#00b259`, danger `#f5434a`, background `#f8f8f8`,
  typeface PingARLT at 400/500/700.
- **Measured** — the live marketing site (browser, 2026-12-10): H1 60/1.2, buttons 8px,
  cards 20px, shadow `0 5px 24px rgba(0,0,0,.08)`, and a type scale that also uses 300
  and 800.

The owner ruled (2026-12-11): take the verified colours, keep the measured geometry, and do
**not** ship PingARLT until its licence is confirmed. Almarai was the first stand-in; on
2026-12-11 the owner confirmed there is **no licence** for PingARLT at all, so the product
moved to **IBM Plex Sans Arabic** (SIL OFL 1.1) — the fallback already named in the older ADR.

## Decision

1. **Colour.** `--color-primary` = `--color-ink` = `--color-accent` = `#004d5b`. The indigo
   accent role is retired into teal; mint `#73fcd7` is a surface only (1.26:1 on white).
   Canvas `#f8f8f8`; `--color-surface-sunken` neutralized to `#f1f3f4`.
2. **Semantic split.** Salla's `#00b259` / `#f5434a` fail AA as text (2.80 / 3.63), so they
   ship as `--color-*-fill` for bars, dots and icon marks, while `--color-success` `#0B6B3A`
   (6.61) and `--color-danger` `#B3202A` (6.65) carry every text role. `contrast.test.ts`
   and the badge guards keep proving it.
3. **Type.** IBM Plex Sans Arabic at exactly two weights, 400 and 700, Arabic + Latin subsets,
   subset for the web and self-hosted under `/fonts/`, Arabic Regular preloaded,
   `font-display: optional`. Payload 77,696 B.
4. **Weight honesty.** `check:design` fails `font-thin|extralight|light|medium|semibold|
   extrabold|black` and any `font-weight` of 100/200/300/500/600/800/900. Seen failing on 258
   lines before the sweep.
5. **Geometry.** The measured Salla values win over v2.0's, then step down one: Display
   60/48/36 measured read oversized once Plex's larger x-height shipped, so the owner's
   2026-12-11 call is **48/32/24/18**, body 16/1.5, buttons 8px, cards 20px, sheets 24px.

## Consequences

- **Font licence is settled by exclusion.** The owner confirmed PingARLT has no licence, so it
  is not shipped, not downloaded and not referenced anywhere in the product. Plex (OFL) is the
  face; Almarai stays second in every `--font-*` stack.
- **The Dokan logomark still carries its own multi-stop gradient.** It was re-tinted into the
  teal→mint family so it does not clash, but it is the one asset whose colour is not a token.
  Flagged for the owner's review.
- **Subsetting is allowed and used.** OFL permits modification, so the four faces are cut to
  the Arabic block + presentation forms and ASCII + currency, hinting dropped: 125,796 B of
  published subsets → 77,696 B. `OFL.txt` ships next to the files.
- **`--color-secondary`** exists as a token only so future components can reach the Salla
  mint by name; nothing may use it as an ink.
