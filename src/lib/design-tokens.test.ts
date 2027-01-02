import { readFileSync, globSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Contrast guard for the design tokens.
 *
 * The Aug-2026 audit found muted/secondary text under 3:1; those values were fixed
 * by hand and nothing stopped the next one from regressing. This test closes that.
 *
 * Two halves, deliberately:
 *
 *  1. Explicit TOKEN PAIRS for text that is written inline in JSX
 *     (`text-[var(--color-text-muted)]`), which no static parse can enumerate.
 *  2. Parsed BADGE RULES — the test reads `.badge-*` out of globals.css, resolves the
 *     `var(-- …)` in its own `color`/`background`, and checks THOSE. A hand-maintained
 *     list would have been written with the already-fixed pair and passed while the
 *     real declaration was still broken; reading the declaration is what makes the
 *     red/green cycle honest, and it keeps guarding the badge after future edits.
 *
 * Every pair here is NORMAL-size UI text (badges and hints are 12px), so the WCAG 2.1
 * AA bar is 4.5:1 — not the 3:1 allowance that large or bold-large text would earn.
 */
const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8');

function token(name: string): string {
  const m = css.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`));
  if (!m) throw new Error(`token --${name} not found in src/app/globals.css`);
  return m[1];
}

/** The declaration block of a simple class selector, e.g. `.badge-delivered { … }`. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  if (!m) throw new Error(`rule ${selector} not found in src/app/globals.css`);
  return m[1];
}

function declaration(block: string, property: string): string {
  // Strip CSS comments FIRST. The Wave 3 fixes put an explanatory comment inside the blocks
  // they change, and a comment sits between the previous `;` and the property - so the naive
  // (?:^|;) anchor missed the very declaration it was meant to read. Stripping keeps this
  // guardrail honest against real CSS, comments included.
  const clean = block.replace(/\/\*[\s\S]*?\*\//g, '');
  const m = clean.match(new RegExp(`(?:^|;)\\s*${property}:\\s*([^;]+)`));
  if (!m) throw new Error(`no "${property}" declaration in block: ${block.trim().slice(0, 80)}`);
  return m[1].trim();
}

/** `var(--color-x)` → its hex; a literal colour passes through. */
function resolveColor(value: string): string {
  const v = value.match(/var\(\s*--([a-z0-9-]+)\s*\)/i);
  return v ? token(v[1]) : value;
}

function channel(c: number): number {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function ratio(fg: string, bg: string): number {
  const a = luminance(fg);
  const b = luminance(bg);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

/** [foreground, background, what it renders] — text written inline in JSX. */
const PAIRS: [string, string, string][] = [
  ['color-text', 'color-bg', 'body text on the page background'],
  ['color-text', 'color-surface', 'body text on a card'],
  ['color-text-secondary', 'color-bg', 'secondary text on the page background'],
  ['color-text-secondary', 'color-surface', 'secondary text on a card'],
  ['color-text-secondary', 'color-surface-sunken', 'table header on the sunken surface'],
  ['color-text-muted', 'color-bg', 'hint text on the page background'],
  ['color-text-muted', 'color-surface', 'hint text on a card'],
  ['color-primary', 'color-surface', 'primary action text on a card'],
];

describe('design tokens meet WCAG AA (4.5:1) for normal-size text', () => {
  it.each(PAIRS)('%s on %s — %s', (fg, bg, label) => {
    expect(ratio(token(fg), token(bg)), `${label} (${token(fg)} on ${token(bg)})`).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    '.badge-pending',
    '.badge-preparing',
    '.badge-ready',
    '.badge-delivered',
    '.badge-cancelled',
  ])('%s clears 4.5:1 against its own tint', (selector) => {
    const block = rule(selector);
    const fg = resolveColor(declaration(block, 'color'));
    const bg = resolveColor(declaration(block, 'background'));
    expect(ratio(fg, bg), `${selector} (${fg} on ${bg})`).toBeGreaterThanOrEqual(4.5);
  });
});

/**
 * Wave 3 T1 (audit T1 #1, CRITICAL) - WCAG 2.2 SC 2.4.11 / 1.4.11: a focus indicator must be
 * at least 3:1 against what it sits on. The old ring was rgba(79,70,229,.25), which composites
 * to #D3D1F8 on white - a measured 1.47:1, so keyboard focus was effectively invisible.
 */
describe('focus indicator is perceivable (WCAG 2.2 SC 2.4.11 / 1.4.11: 3:1)', () => {
  it(':focus-visible uses a solid outline in --color-accent (v2.0)', () => {
    const block = rule('*:focus-visible');
    const outline = declaration(block, 'outline');
    expect(outline, 'outline must not be none').not.toMatch(/none/);
    expect(outline).toMatch(/var\(--color-accent\)/);
    expect(ratio(token('color-accent'), token('color-surface'))).toBeGreaterThanOrEqual(3);
    expect(ratio(token('color-accent'), token('color-bg'))).toBeGreaterThanOrEqual(3);
  });
});

/**
 * Wave 3 T2 (audit T1 #2, CRITICAL) - WCAG 1.4.11: the boundary that makes a control
 * perceivable needs 3:1. --color-border is rgba(20,20,15,.08) = a 1.18:1 hairline, which is
 * correct for a divider and a failure as a control boundary.
 */
describe('form control boundaries meet WCAG 1.4.11 (3:1)', () => {
  it('--color-border-control clears 3:1 against every surface it is drawn on', () => {
    const c = token('color-border-control');
    for (const bg of ['color-surface', 'color-bg', 'color-surface-sunken']) {
      expect(ratio(c, token(bg)), `${c} on ${token(bg)}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('.input renders that token, not the decorative hairline', () => {
    const block = rule('.input, .select, .textarea');
    expect(declaration(block, 'border')).toMatch(/var\(--color-border-control\)/);
  });

  it('.card and table dividers keep the decorative hairline', () => {
    // The fix must not turn every divider into a heavy line.
    const card = rule('.card');
    expect(declaration(card, 'border')).toMatch(/var\(--color-border\)/);
  });
});

/**
 * Wave 3 T4 (audit T1 #4) - WCAG 1.4.3 at the COMPONENT level.
 *
 * This finding survived the original audit because the guard watched globals.css while the
 * real product renders a Tailwind class string from a component. So the component is parsed
 * too: its tone pairs are resolved from the tokens and measured, and the specific class that
 * caused the 4.34:1 is named so it cannot come back.
 */
// The chip's palette moved into the shared tone map (critique 2027-01-02, F10).
const statusChip = readFileSync(resolve(process.cwd(), 'src/lib/status-tone.ts'), 'utf8');

describe('StatusChip tones meet 4.5:1 (WCAG 1.4.3)', () => {
  const tones: [string, string, string][] = [
    ['color-accent', 'color-accent-tint', 'pending'],
    ['color-warn', 'color-warn-tint', 'preparing'],
    ['color-success', 'color-success-tint', 'ready'],
    ['color-text-secondary', 'color-surface-sunken', 'delivered'],
    ['color-danger', 'color-danger-tint', 'cancelled'],
  ];
  it.each(tones)('%s on %s - %s', (fg, bg, label) => {
    expect(ratio(token(fg), token(bg)), label).toBeGreaterThanOrEqual(4.5);
  });

  it('the delivered tone does not use text-muted on the sunken surface', () => {
    const delivered = statusChip.match(/neutral:\s*'([^']+)'/)?.[1] ?? '';
    expect(delivered).not.toMatch(/color-text-muted/);
    expect(delivered).toMatch(/color-text-secondary/);
  });
});

describe('the focus ring cannot be defeated by a control rule (audit T1 #1)', () => {
  it('the control block does not declare outline: none', () => {
    // This is not hypothetical: `outline: none` inside the UNLAYERED .input rule outranked the
    // focus rule in @layer base (layers lose to unlayered rules at equal specificity), so the
    // ring was invisible on every input while the skip link showed it. Measured in Chrome.
    // Comments stripped: this very rule carries a comment explaining the removed declaration,
    // and a naive match read the comment as the declaration (the same trap as the T1 #2 parser).
    const block = rule('.input, .select, .textarea').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(block).not.toMatch(/outline\s*:\s*none/);
  });

  it('the ring declaration is top-level, not nested inside @layer', () => {
    // It sat inside `@layer base { ... }` (indented) and lost the cascade to the unlayered
    // `.input { outline: none }` at equal specificity. Unlayered + later in the file is what
    // makes the ring win, so the rule that DECLARES it must start at column 0.
    const topLevel = css.match(/^\*:focus-visible\s*\{([\s\S]*?)\n\}/m);
    expect(topLevel, 'a top-level *:focus-visible rule must exist').toBeTruthy();
    expect(topLevel![1]).toMatch(/outline:\s*2px solid var\(--color-accent\)/);

    // A nested copy may only adjust transitions (the reduced-motion block does exactly that);
    // it must never re-declare the ring, where an unlayered rule could outrank it again.
    for (const nested of css.matchAll(/^[ \t]+\*:focus-visible\s*\{([\s\S]*?)\n\}/gm)) {
      expect(nested[1], 'a nested rule must not (re)declare the ring').not.toMatch(/\boutline\s*:/);
    }
  });

});

describe('the radius scale is ascending (audit T1 #9)', () => {
  it('sm < md < lg < xl, as every call site assumes', () => {
    // The scale shipped with lg = 14px and xl = 12px: a SMALLER "xl" than "lg", which inverts the
    // meaning of the token for every future contributor. 12px is Tailwind's own default for
    // `rounded-xl`, so the rendering matched the utility while the token semantics were wrong.
    const order = ['radius-sm', 'radius-md', 'radius-lg', 'radius-xl'];
    // A local read, NOT the token() helper: token() resolves HEX COLOURS (`--x: #RRGGBB`), and
    // asking it for a length would have thrown 'not found' instead of measuring anything.
    const px = order.map((n) => {
      const m = css.match(new RegExp(`--${n}:\\s*(\\d+)px`));
      return m ? Number(m[1]) : NaN;
    });
    expect(px.every(Number.isFinite), `tokens not found: ${JSON.stringify(px)}`).toBe(true);
    expect(px, `radius scale must ascend: ${JSON.stringify(px)}`).toEqual([...px].sort((a, b) => a - b));
    expect(new Set(px).size, 'a duplicate radius is not a scale').toBe(px.length);
  });
});

describe('Arabic legibility floor (audit T1 #19)', () => {
  it('no UI text below 12px — the floor is the caption role now', () => {
    // Arabic at 10px loses its dots and diacritic spacing - the finding counted 63 uses of 10px/11px
    // in one UI. The floor was 11.5px, but 11.5 was doing four different jobs (label, caption, badge,
    // helper) and read as a flat scale. Wave 2 raised every one of those 95 usages to the caption
    // token (12px) and made 12 the floor: nothing may render smaller, and `text-caption` is the name
    // for it. A guard cannot see what a className is written on, so the rule has no exceptions.
    const px = (v: string) => (v.endsWith('rem') ? parseFloat(v) * 16 : parseFloat(v));
    const offenders: string[] = [];
    for (const f of globSync('src/**/*.{ts,tsx}').filter((f) => !/\.test\./.test(f))) {
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        for (const m of line.matchAll(/text-\[(\d*\.?\d+)(px|rem)\]/g)) {
          const size = px(m[1] + m[2]);
          if (size < 12) offenders.push(`${f}:${i + 1} ${m[0]} (${size}px)`);
        }
      });
    }
    expect(offenders, 'text below the Arabic floor: use text-caption (12px)').toEqual([]);
  });

  it('no CSS font-size below 12px either (the sheet is not covered by the JSX scan)', () => {
    // .chip-addon shipped font-size: 11.5px while this suite was green: the loop above only globs
    // ts/tsx, so a size declared in globals.css was invisible to the floor (audit X-13).
    const sheet = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8');
    const px = (v: string) => (v.endsWith('rem') ? parseFloat(v) * 16 : v.endsWith('px') ? parseFloat(v) : NaN);
    const offenders: string[] = [];
    for (const m of sheet.matchAll(/font-size\s*:\s*([^;]+);/g)) {
      const size = px(m[1].trim());
      if (Number.isFinite(size) && size < 12) offenders.push(`${m[1].trim()} (${size}px)`);
    }
    expect(offenders, 'the 12px floor applies to globals.css too').toEqual([]);
  });
});

describe('CSS declarations the browser accepts', () => {
  // `background-position` has no logical keywords (start/end). A declaration using one is dropped
  // whole, and the image paints at 0% 0% - which is how every `.select` shipped its chevron in the
  // physical top-left corner while `padding-inline-start` reserved the opposite edge (audit X-08).
  // The sheet's other guesswork is invisible to tsc, so it is pinned here.
  const sheet = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8');

  it('background-position never uses a logical keyword', () => {
    const bad = [...sheet.matchAll(/background-position\s*:\s*([^;]+);/g)]
      .map((m) => m[1].trim())
      .filter((v) => /\b(?:start|end|inline-start|inline-end)\b/.test(v));
    expect(bad, 'background-position takes left/right/center, never start/end').toEqual([]);
  });

  it('the select reserves the inline-END edge for its chevron', () => {
    const block = sheet.match(/\.select\s*\{([\s\S]*?)\}/);
    expect(block, '.select rule not found').not.toBeNull();
    expect(block![1]).toMatch(/padding-inline-end:\s*2rem/);
    expect(sheet).toMatch(/\[dir="rtl"\]\s+\.select\s*\{[^}]*background-position:\s*left\b/);
  });
});

describe('button variants own their colour', () => {
  // `.btn-ghost` is UNLAYERED CSS, so a Tailwind `text-[var(--color-danger)]` next to it lands in
  // `@layer utilities` and loses: the button computed #6B6F68 while the source said danger (audit
  // X-09). Colour belongs to the variant - same rule the UI standards already state for repaints.
  it('no btn-ghost is repainted with a text colour utility', () => {
    const offenders: string[] = [];
    for (const f of globSync('src/**/*.tsx').filter((f) => !/\.test\./.test(f))) {
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (!/className="[^"]*\bbtn\b[^"]*\bbtn-ghost\b/.test(line)) return;
          const m = line.match(/\btext-(?:white|black|\[\s*var\(--color-[a-z-]+\)\s*\])/);
          if (m) offenders.push(`${f}:${i + 1} ${m[0]}`);
        });
    }
    expect(offenders, 'use a variant (btn-ghost-danger / btn-ghost-success); do not repaint it').toEqual([]);
  });
});

describe('retired palette', () => {
  // The product retired indigo when the brand became violet #7047EB, but the landing kept painting
  // indigo #C7D2FE and indigo/teal radial gradients (audit X-19) while DESIGN_SYSTEM.md says the
  // only non-neutral colour is the brand and forbids decorative gradients. Owner decision D-1
  // (2026-10-25): the public pages follow the product. This keeps them from drifting back.
  // v2.0: the platform retired VIOLET (the old brand fill). Indigo #4F46E5 is now
  // the shipped accent, so it is no longer on the retired list. The brand mark
  // (src/components/brand) keeps the logo's own violet gradient as a documented
  // identity exception (DESIGN_SYSTEM §8), so it is excluded from this scan.
  const retired = /#C7D2FE|#7047EB|#6034DC|#4E27BC|#F1ECFE|#E6DBFE|rgba\(\s*99\s*,\s*102\s*,\s*241|rgba\(\s*20\s*,\s*184\s*,\s*166/i;
  const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  it('nothing paints the retired indigo/teal/violet palette', () => {
    const hits: string[] = [];
    for (const f of globSync('src/**/*.{tsx,ts,css}').filter((f) => !/\.test\./.test(f) && !f.includes('components/brand/'))) {
      strip(readFileSync(f, 'utf8'))
        .split('\n')
        .forEach((line, i) => {
          if (retired.test(line)) hits.push(`${f}:${i + 1} ${line.trim().slice(0, 90)}`);
        });
    }
    expect(hits, 'the public palette is violet; indigo/teal are retired').toEqual([]);
  });
});

/**
 * DESIGN.md is the spec an agent reads before touching UI; it used to disagree with
 * globals.css on the type scale and the radii (and with itself on the card radius) —
 * critique 2027-01-02, F25. These two guards fail the day either drifts again.
 */
describe('DESIGN.md matches the tokens', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8');
  const md = readFileSync(resolve(process.cwd(), 'DESIGN.md'), 'utf8');

  it('every type step in DESIGN.md equals the clamp() endpoints in globals.css', () => {
    const steps: [string, string][] = [
      ['display', 'Display'],
      ['h1', 'H1'],
      ['h2', 'H2'],
      ['h3', 'H3'],
      ['body', 'Body'],
      ['small', 'Small'],
      ['caption', 'Caption'],
      ['label', 'Label'],
    ];
    for (const [tokenName, mdName] of steps) {
      const clamp = css.match(new RegExp(`--text-${tokenName}:\\s*clamp\\(([^)]+)\\)`));
      expect(clamp, `--text-${tokenName} clamp`).toBeTruthy();
      const parts = clamp![1].split(',').map((p) => p.trim());
      const toPx = (v: string) => Math.round(parseFloat(v) * 16);
      const range = `${toPx(parts[0])}→${toPx(parts[2])}`;
      expect(md, `${mdName} should read ${range}`).toContain(range);
    }
  });

  it('the radius scale in DESIGN.md equals the radius tokens', () => {
    const tokens = ['xs', 'sm', 'md', 'lg', 'xl'].map((n) => {
      const m = css.match(new RegExp(`--radius-${n}:\\s*(\\d+)px`));
      expect(m, `--radius-${n}`).toBeTruthy();
      return m![1];
    });
    const line = md.match(/\*\*Radius scale:\*\*([\s\S]*?)\n-/);
    expect(line, 'DESIGN.md radius line').toBeTruthy();
    const listed = [...line![1].matchAll(/(\d+)px/g)].map((m) => m[1]).slice(0, 5);
    expect(listed).toEqual(tokens);
  });
});
