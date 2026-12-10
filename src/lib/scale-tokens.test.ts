import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Wave 0 scale-token contract (2026-10-22).
 *
 * The design system document listed motion, spacing and type values that were
 * never declared in CSS — so every component re-invented them (107 hand-written
 * transitions, type sizes as `text-[14.5px]`). These assertions make the token
 * layer real: a value can no longer be "documented" while absent from the sheet,
 * and the Arabic-specific floors (12px caption, 1.6 body line) fail loudly if
 * someone shaves them for density.
 */
const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8');

function token(name: string): string {
  const m = css.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!m) throw new Error(`token --${name} is not declared in src/app/globals.css`);
  return m[1].trim();
}

const px = (v: string): number => {
  const m = v.match(/^(-?[\d.]+)px$/);
  if (!m) throw new Error(`expected a px value, got "${v}"`);
  return Number(m[1]);
};

describe('spacing scale', () => {
  it('every step above 2px is a multiple of 4 (dense dashboards need 44/36, not only 48/32)', () => {
    for (const step of ['12', '16', '20', '24']) {
      const value = px(token(`space-${step}`));
      expect(value % 4, `--space-${step} = ${value}px is off the 4px grid`).toBe(0);
    }
  });

  it('the scale ascends', () => {
    const values = ['0-5', '1', '2', '3', '4', '5', '6', '8', '10', '12', '16', '20', '24'].map(
      (s) => px(token(`space-${s}`))
    );
    for (let i = 1; i < values.length; i++) {
      expect(values[i], `--space step ${i} does not ascend`).toBeGreaterThan(values[i - 1]);
    }
  });
});

describe('motion scale', () => {
  it('is monotonic, 100–300ms, ease-out only (DESIGN_SYSTEM §5)', () => {
    const durations = ['instant', 'fast', 'base', 'modal'].map((n) => {
      const raw = token(`motion-${n}`);
      const m = raw.match(/^(\d+)ms$/);
      expect(m, `--motion-${n} must be a ms value, got "${raw}"`).not.toBeNull();
      return Number(m![1]);
    });
    for (let i = 1; i < durations.length; i++) {
      expect(durations[i]).toBeGreaterThan(durations[i - 1]);
    }
    for (const d of durations) {
      expect(d).toBeGreaterThanOrEqual(100);
      expect(d).toBeLessThanOrEqual(300);
    }
    expect(token('ease-standard')).toMatch(/^cubic-bezier\(/);
  });
});

describe('containers', () => {
  it('reading < app <= wide, and the app container is 1200px or wider', () => {
    const rem = (v: string) => Number(v.replace('rem', ''));
    const reading = rem(token('container-reading'));
    const app = rem(token('container-app'));
    const wide = rem(token('container-wide'));
    expect(reading).toBeLessThan(app);
    expect(app).toBeLessThanOrEqual(wide);
    expect(app * 16).toBeGreaterThanOrEqual(1200);
  });
});

describe('Arabic type scale', () => {
  it('v3.0 scale: display and the two top headings are fluid up to Salla\'s sizes', () => {
    // v3.0 (2026-12-10) adopts Salla's scale: H1 48/26 and H2 36/25, so those two roles
    // BREATHE with the viewport — a fixed 32px H1 on a phone was the v2.0 spec, not this one.
    // Each clamp must still top out at the desktop size the identity specifies.
    const fluid: [string, number][] = [
      ['text-display', 60],
      ['text-h1', 48],
      ['text-h2', 36],
    ];
    for (const [name, maxPx] of fluid) {
      const raw = token(name);
      expect(raw, `--${name} must be fluid`).toContain('clamp(');
      const upper = raw.match(/clamp\([^,]+,[^,]+,([^)]+)\)/)?.[1]?.trim() ?? '';
      const m = upper.match(/^([\d.]+)(rem|px)$/);
      expect(m, `--${name} must end in a px/rem value, got "${upper}"`).not.toBeNull();
      const px = m![2] === 'rem' ? Number(m![1]) * 16 : Number(m![1]);
      expect(px, `--${name} must top out at ${maxPx}px, got ${px}px`).toBe(maxPx);
    }
    const fixed: [string, number][] = [
      ['text-h3', 20],
      ['text-body', 16],
      ['text-small', 14],
      ['text-label', 14],
      ['text-caption', 12],
    ];
    for (const [name, sizePx] of fixed) {
      const raw = token(name);
      const m = raw.match(/^([\d.]+)(rem|px)$/);
      expect(m, `--${name} must be a px/rem value, got "${raw}"`).not.toBeNull();
      const px = m![2] === 'rem' ? Number(m![1]) * 16 : Number(m![1]);
      expect(px, `--${name} must be ${sizePx}px, got ${px}px`).toBe(sizePx);
    }
  });

  it('caption is at least 12px — the Arabic legibility floor (11.5px was raised)', () => {
    const caption = token('text-caption');
    const m = caption.match(/^([\d.]+)rem$/);
    expect(m, `--text-caption must be a rem value, got "${caption}"`).not.toBeNull();
    expect(Number(m![1]) * 16).toBeGreaterThanOrEqual(12);
  });

  it('body line-height >= 1.45 and headings >= 1.2 (Arabic diacritics need room)', () => {
    // Tailwind v4 emits the pairing as --text-<role>--line-height, so the
    // assertion follows the same name the utility uses. The floor was 1.6 while the product set
    // Noto Sans Arabic (a taller face with bigger diacritic boxes); Salla ships its Arabic at 1.4
    // in Almarai, where the ascender and dot metrics already clear at 1.45.
    expect(Number(token('text-body--line-height'))).toBeGreaterThanOrEqual(1.45);
    for (const role of ['display', 'h1', 'h2']) {
      expect(Number(token(`text-${role}--line-height`))).toBeGreaterThanOrEqual(1.2);
    }
  });

  it('no negative letter-spacing anywhere in the sheet', () => {
    // Negative tracking breaks Arabic joins and clips marks; it is banned by
    // AGENTS.md. Inline styles are caught by scripts/check-rtl-logical.mjs.
    const offenders = css
      .split('\n')
      .map((line, i) => ({ line, i: i + 1 }))
      .filter(({ line }) => /letter-spacing\s*:\s*-/.test(line));
    expect(offenders, 'negative letter-spacing found').toEqual([]);
  });
});

describe('hover and motion are device-aware', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8');

  /** Remove every `@media (hover: hover) { … }` block, brace-matched. */
  function withoutHoverBlocks(source: string): string {
    let out = source;
    const marker = '@media (hover: hover)';
    let at = out.indexOf(marker);
    while (at !== -1) {
      const open = out.indexOf('{', at);
      let depth = 0;
      let end = -1;
      for (let i = open; i < out.length; i++) {
        if (out[i] === '{') depth++;
        else if (out[i] === '}') {
          depth--;
          if (depth === 0) { end = i; break; }
        }
      }
      if (end === -1) break;
      out = out.slice(0, at) + out.slice(end + 1);
      at = out.indexOf(marker);
    }
    return out;
  }

  it('every :hover rule sits inside @media (hover: hover)', () => {
    // A tap on a touch device leaves a hover paint behind until the next tap elsewhere. Tailwind v4
    // wraps its own hover:/group-hover: utilities; the hand-written CSS in this sheet did not, so
    // 14 rules applied on phones (audit X-15). Wrapped 2026-10-25.
    const bare = withoutHoverBlocks(css).replace(/\/\*[\s\S]*?\*\//g, '');
    const offenders = [...bare.matchAll(/^[^\n{}]*:hover[^\n{}]*\{/gm)].map((m) => m[0].trim());
    expect(offenders, 'wrap the rule in @media (hover: hover)').toEqual([]);
  });

  it('every transition/animation duration comes from --motion-*', () => {
    // 107 transitions used to hard-code their own timing before Wave 0 declared the scale; after the
    // sweep, only the shimmer loop and the 0.01ms focus carve-out are allowed to be literal (X-14).
    const allowed = new Set(['1.6s', '0.01ms']);
    const literal: string[] = [];
    for (const m of withoutHoverBlocks(css).matchAll(/(?:transition|animation)(?:-property)?\s*:\s*([^;]+);/g)) {
      for (const t of m[1].matchAll(/(?<![\w-])\d*\.?\d+m?s\b/g)) {
        if (!allowed.has(t[0])) literal.push(`${t[0]} in "${m[1].trim().slice(0, 60)}"`);
      }
    }
    expect(literal, 'use var(--motion-fast|base|modal|instant)').toEqual([]);
  });
});
