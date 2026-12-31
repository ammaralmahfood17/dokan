import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Fluid type scale v3 (2026-12-31) — the measured matrix.
 *
 * The tokens are clamp(min, rem + vi, max): they follow the VIEWPORT.
 * The widget steps (.t-title / .t-body / .t-meta) are clamp(min, rem + cqi, max):
 * they follow the CONTAINER they were given (see `.cq` in globals.css).
 *
 * This file evaluates the math the browser will do — 1rem = 16px, 1vi = 1vw =
 * width/100, 1cqi = container width/100 — at the widths the design review asked
 * for (320/768/1024/1440 screens, 280/400/800 widget boxes) and pins:
 *   - the floors (body >= 16, caption >= 13),
 *   - monotonicity (a wider screen never shrinks text),
 *   - the ladder (h1 >= h2 >= h3 >= body >= small >= caption at every width),
 *   - the caps (text stops growing at the max).
 */
const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8');

const REM = 16;
const SCREENS = [320, 768, 1024, 1440] as const;
const WIDGETS = [280, 400, 800] as const;

function token(name: string): string {
  const m = css.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!m) throw new Error(`--${name} not declared in globals.css`);
  return m[1].trim();
}

/** Evaluate a clamp(min, preferred, max) in px. `width` is the viewport for the
 *  screen tokens (vi) and the container width for the widget steps (cqi) — both
 *  are 1% of that reference, so the same math applies. */
function evaluate(expr: string, width: number): number {
  const clampMatch = expr.match(/^clamp\((.+)\)$/);
  if (!clampMatch) throw new Error(`not a clamp(): ${expr}`);
  const parts = splitTopLevel(clampMatch[1]);
  if (parts.length !== 3) throw new Error(`clamp needs 3 args: ${expr}`);
  const values = parts.map((p) => evalTerm(p, width));
  return Math.min(Math.max(values[0], values[1]), values[2]);
}

function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

function evalTerm(term: string, width: number): number {
  const clean = term.replace(/\s+/g, ' ').trim();
  const pieces = clean.split(/\s+(?=[+-])/);
  let sum = 0;
  for (const piece of pieces) {
    const m = piece.trim().match(/^([+-]?)\s*([\d.]+)\s*(rem|vi|vw|cqi|px)$/);
    if (!m) throw new Error(`cannot evaluate term "${piece}" in "${term}"`);
    const sign = m[1] === '-' ? -1 : 1;
    const n = Number(m[2]);
    const unit = m[3];
    const px =
      unit === 'rem'
        ? n * REM
        : unit === 'px'
          ? n
          : (n * width) / 100; // vi / vw / cqi — 1% of the reference box
    sum += sign * px;
  }
  return sum;
}

function widgetRule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  if (!m) throw new Error(`rule ${selector} not found`);
  const size = m[1].replace(/\/\*[\s\S]*?\*\//g, '').match(/font-size:\s*([^;]+);/);
  if (!size) throw new Error(`no font-size in ${selector}`);
  return size[1].trim();
}

const ROLES = ['display', 'h1', 'h2', 'h3', 'body', 'small', 'label', 'caption'] as const;

const screenValue = (role: string, width: number) => evaluate(token(`text-${role}`), width);
const widgetValue = (selector: string, width: number) => evaluate(widgetRule(selector), width);

describe('screen scale (clamp + vi) at 320 / 768 / 1024 / 1440', () => {
  it('the ladder holds at every width: h1 >= h2 >= h3 >= body >= small >= caption', () => {
    for (const w of SCREENS) {
      const v = Object.fromEntries(ROLES.map((r) => [r, screenValue(r, w)]));
      expect(v.h1, `h1 < h2 at ${w}`).toBeGreaterThanOrEqual(v.h2);
      expect(v.h2, `h2 < h3 at ${w}`).toBeGreaterThanOrEqual(v.h3);
      expect(v.h3, `h3 < body at ${w}`).toBeGreaterThanOrEqual(v.body);
      expect(v.body, `body < small at ${w}`).toBeGreaterThanOrEqual(v.small);
      expect(v.small, `small < caption at ${w}`).toBeGreaterThanOrEqual(v.caption);
    }
  });

  it('floors: body never below 16px, caption never below 13px, nothing below 13px', () => {
    for (const w of SCREENS) {
      expect(screenValue('body', w), `body at ${w}`).toBeGreaterThanOrEqual(16);
      expect(screenValue('caption', w), `caption at ${w}`).toBeGreaterThanOrEqual(13);
      for (const r of ROLES) {
        expect(screenValue(r, w), `${r} at ${w}`).toBeGreaterThanOrEqual(13);
      }
    }
  });

  it('text never shrinks when the screen grows (screens 320 → 1440)', () => {
    for (const r of ROLES) {
      const values = SCREENS.map((w) => screenValue(r, w));
      for (let i = 1; i < values.length; i++) {
        expect(values[i], `${r} shrank from ${SCREENS[i - 1]} to ${SCREENS[i]}: ${values[i]}`).toBeGreaterThanOrEqual(
          values[i - 1] - 1e-6
        );
      }
    }
  });

  it('caps: text stops growing at the max (body <= 18px, caption <= 14px at 1440)', () => {
    expect(screenValue('body', 1440)).toBeLessThanOrEqual(18);
    expect(screenValue('caption', 1440)).toBeLessThanOrEqual(14);
    expect(screenValue('h1', 1440)).toBeLessThanOrEqual(28);
  });
});

describe('widget scale (clamp + cqi) at 280 / 400 / 800 container widths', () => {
  it('the container layer exists: .cq sets inline-size containment', () => {
    expect(css).toMatch(/\.cq\s*\{\s*container-type:\s*inline-size;/);
  });

  it('titles grow with the widget and keep their floors/caps', () => {
    const values = WIDGETS.map((w) => widgetValue('.t-title', w));
    expect(values[0]).toBeGreaterThanOrEqual(17); // 1.0625rem floor
    expect(values[2]).toBeLessThanOrEqual(24); // 1.5rem cap
    expect(values[1]).toBeGreaterThan(values[0]);
  });

  it('widget body text never drops below 16px and never exceeds 18px', () => {
    for (const w of WIDGETS) {
      expect(widgetValue('.t-body', w), `t-body at ${w}`).toBeGreaterThanOrEqual(16);
      expect(widgetValue('.t-body', w), `t-body at ${w}`).toBeLessThanOrEqual(18);
    }
  });

  it('widget meta text stays above the 13px caption floor', () => {
    for (const w of WIDGETS) {
      expect(widgetValue('.t-meta', w), `t-meta at ${w}`).toBeGreaterThanOrEqual(13);
      expect(widgetValue('.t-meta', w), `t-meta at ${w}`).toBeLessThanOrEqual(15);
    }
  });

  it('a wider widget is never smaller: monotonic across 280 → 400 → 800', () => {
    for (const selector of ['.t-title', '.t-body', '.t-meta']) {
      const values = WIDGETS.map((w) => widgetValue(selector, w));
      for (let i = 1; i < values.length; i++) {
        expect(values[i], `${selector} shrank at ${WIDGETS[i]}`).toBeGreaterThanOrEqual(values[i - 1] - 1e-6);
      }
    }
  });

  it('widget steps are ordered: title > body > meta at every width', () => {
    for (const w of WIDGETS) {
      expect(widgetValue('.t-title', w)).toBeGreaterThan(widgetValue('.t-body', w));
      expect(widgetValue('.t-body', w)).toBeGreaterThan(widgetValue('.t-meta', w));
    }
  });
});

describe('no fixed px for text', () => {
  it('globals.css declares no font-size in px', () => {
    const pxSizes = [...css.matchAll(/font-size\s*:\s*[\d.]+px/g)].map((m) => m[0]);
    expect(pxSizes, 'font-size in px found — use rem/clamp').toEqual([]);
  });
});
