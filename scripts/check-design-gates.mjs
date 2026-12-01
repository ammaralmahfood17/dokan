/**
 * Design-system grep gates (v2.1 §7).
 *
 * Two scopes on purpose:
 *  - LEGACY scope (ROOTS): the surfaces rebuilt in the redesign. The older rules
 *    (hex/gradient/physical/spelling…) run here only — the remaining dashboard
 *    screens are migrated wave by wave (that widening is the Phase-1 sweep in
 *    docs/appllama-design-bar-plan.md, not a switch to flip).
 *  - APP-WIDE scope (src): the shape-lock and label-lock rules, which the whole
 *    codebase already satisfies, so a regression anywhere fails CI.
 *
 *   node scripts/check-design-gates.mjs
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOTS = [
  'src/app/page.tsx',
  'src/app/[projectSlug]',
  'src/components/menu',
  'src/components/ui',
];
const APP_WIDE = 'src';
const TOKENS = 'src/app/globals.css';

function walk(path, out = []) {
  if (!statSync(path).isDirectory()) {
    if (/\.(tsx?|css)$/.test(path)) out.push(path);
    return out;
  }
  for (const entry of readdirSync(path)) walk(join(path, entry), out);
  return out;
}

const isTest = (f) => f.endsWith('.test.tsx') || f.endsWith('.test.ts');
const legacyFiles = ROOTS.flatMap((r) => walk(r)).filter((f) => !isTest(f));
const allFiles = walk(APP_WIDE).filter((f) => !isTest(f) && f.endsWith('.tsx'));

const rules = [
  {
    id: 'hex',
    test: (line) => /#[0-9a-fA-F]{3,8}\b/.test(line),
    why: 'hard-coded colour (use a token)',
  },
  {
    id: 'gradient',
    test: (line) =>
      /bg-gradient|(linear|radial|conic)-gradient/.test(line) &&
      !/maskImage|WebkitMaskImage|transparent, black/.test(line),
    why: 'gradient',
  },
  {
    id: 'physical',
    test: (line) => /\b(ml|mr|pl|pr|text-left|text-right|rounded-l|rounded-r)-/.test(line),
    why: 'physical direction class (use logical)',
  },
  {
    id: 'letter-spacing',
    test: (line) => /letter-spacing\s*:\s*-/.test(line),
    why: 'negative letter-spacing',
  },
  {
    id: 'english-leak',
    test: (line) => /\bTODAY\b|TABLE-/.test(line) && !line.trim().startsWith('//'),
    why: 'English label leaked into the UI',
  },
  {
    id: 'spelling',
    test: (line) => /تيليقرام|حالياً/.test(line),
    why: 'spelling (تيليجرام / حاليًا)',
  },
  {
    id: 'currency',
    test: (line) => /\$\{currency\}/.test(line) && /formatMoney|moneyParts/.test(line),
    why: 'manual currency concatenation',
  },
];

// ── Shape lock (app-wide): every radius comes from the stated scale ──────────
// Stated scale: xs 4 · sm 6 · md 10 · lg 14 · xl 20 · full. Anything else is a
// finding. The decorative phone bezel on the landing hero (2.25rem) is rem, not
// px, and is intentionally left bespoke.
const RADIUS_SCALE = new Set([4, 6, 10, 14, 20]);
const RADIUS_PX = /\brounded(?:-[a-z]{1,2})?-\[(\d+(?:\.\d+)?)px\]/;
const RADIUS_KEYWORD = /\brounded(?:-[a-z]{1,2})?-(sm|md|lg|xl|2xl|3xl)\b/;

// ── Label lock (app-wide): one phrasing per intent ──────────────────────────
// Only the intents we have canonicalised. Each entry: [banned synonym, canonical].
// Matched only when the phrase IS the label (a standalone string literal or JSX
// text node) — not when it occurs inside a sentence like «تمت الإضافة إلى السلة».
const LABEL_SYNONYMS = [
  ['إضافة للسلة', 'أضف إلى السلة'],
  ['أضف للسلة', 'أضف إلى السلة'],
  ['إضافة إلى السلة', 'أضف إلى السلة'],
  ['احفظ', 'حفظ'],
  ['موافق', 'تأكيد'],
].map(([banned, canonical]) => {
  const esc = banned.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {
    banned,
    canonical,
    re: new RegExp(`(['"\`])${esc}\\1|>\\s*${esc}\\s*<`),
  };
});

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

let failures = 0;
const fail = (file, i, id, why, line) => {
  failures++;
  console.error(`${file}:${i + 1}  [${id}] ${why}\n    ${line.trim().slice(0, 140)}`);
};

// LEGACY scope rules
for (const file of legacyFiles) {
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    for (const rule of rules) {
      if (rule.test(line)) fail(file, i, rule.id, rule.why, line);
    }
    if (EMOJI.test(line) && !line.trim().startsWith('//')) {
      fail(file, i, 'emoji', 'emoji in UI', line);
    }
  });
}

// APP-WIDE shape + label + emoji rules
for (const file of allFiles) {
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const trimmed = line.trim();
    const isComment = trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*');

    const px = line.match(RADIUS_PX);
    if (px && !RADIUS_SCALE.has(parseFloat(px[1]))) {
      fail(file, i, 'radius-scale', 'radius outside the stated scale (xs4/sm6/md10/lg14/xl20)', line);
    }
    const kw = line.match(RADIUS_KEYWORD);
    if (kw) {
      fail(file, i, 'radius-keyword', 'raw Tailwind radius keyword bypasses the token scale', line);
    }
    if (!isComment) {
      for (const { banned, canonical, re } of LABEL_SYNONYMS) {
        if (re.test(line)) {
          fail(file, i, 'label-synonym', `«${banned}» — use «${canonical}»`, line);
        }
      }
      if (EMOJI.test(line)) fail(file, i, 'emoji', 'emoji in UI', line);
    }
  });
}

if (failures) {
  console.error(`\n✗ ${failures} design-gate violation(s)`);
  process.exit(1);
}
console.log(
  `✓ design gates clean (${legacyFiles.length} legacy files + ${allFiles.length} app-wide, token file ${TOKENS} excluded)`
);
