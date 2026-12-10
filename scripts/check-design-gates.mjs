/**
 * Design-system grep gates (v2.2 §7).
 *
 * ONE scope now — all of src. Phase 1 of docs/appllama-design-bar-plan.md widened
 * the design-language rules from the rebuilt surfaces to the whole codebase, so a
 * regression anywhere fails CI:
 *   hex · gradient · physical direction · negative tracking · english-leak ·
 *   spelling · currency · emoji · radius-scale · radius-keyword · label-synonym
 *
 * Comments are stripped before matching (`//` when not part of a URL, and
 * block comments), so a documented `#hex` or «حالياً» inside a comment is never a
 * false positive. The token file defines hex by design: a line that DEFINES a
 * `--color-*` custom property is the one place a hex literal belongs.
 *
 * Literal colour that is legitimately required (brand SVG art, canvas 2D,
 * contrast maths, PWA manifest, DB defaults, the printable QR sheet, the
 * self-contained global-error page, the onboarding palette) is allow-listed per
 * file below — with the reason inline.
 *
 *   node scripts/check-design-gates.mjs
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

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
const files = walk(APP_WIDE).filter((f) => !isTest(f));

// Tailwind v4 scans every non-gitignored file (INCLUDING docs/*.md), so a class-shaped
// literal written in PROSE becomes a real utility. A bracketed value containing a `*`
// compiles to an invalid CSS value and 500s `next dev`. This gate catches that class of
// bug at its source: the text. (globals.css also pins Tailwind's source to src/** so a
// stray literal in docs/scripts can never reach the compiler again.)
// NOTE: the main `walk` only collects .ts/.tsx/.css, so docs need their own walker —
// filtering `walk('docs')` by .md silently yields an empty list (a no-op gate).
function walkMd(path, out = []) {
  if (!statSync(path).isDirectory()) {
    if (path.endsWith('.md')) out.push(path);
    return out;
  }
  for (const entry of readdirSync(path)) walkMd(join(path, entry), out);
  return out;
}
const docFiles = walkMd('docs');
const WILDCARD_UTILITY = /\b[a-z][a-z0-9-]*-\[[^\]]*\*[^\]]*\]/;

/** Remove comments while preserving line numbers (so reported lines match disk). */
function stripComments(src) {
  let out = '';
  let inBlock = false;
  for (const line of src.split('\n')) {
    let cleaned = '';
    let i = 0;
    while (i < line.length) {
      if (inBlock) {
        const end = line.indexOf('*/', i);
        if (end === -1) {
          cleaned += ' '.repeat(line.length - i);
          i = line.length;
        } else {
          cleaned += ' '.repeat(end + 2 - i);
          i = end + 2;
          inBlock = false;
        }
      } else {
        const blk = line.indexOf('/*', i);
        const sl = line.indexOf('//', i);
        const isUrl = sl > 0 && line[sl - 1] === ':';
        const next = [blk, isUrl ? -1 : sl].filter((n) => n !== -1).sort((a, b) => a - b)[0];
        if (next === undefined) {
          cleaned += line.slice(i);
          i = line.length;
        } else if (next === blk) {
          cleaned += line.slice(i, blk);
          i = blk;
          inBlock = true;
        } else {
          cleaned += ' '.repeat(line.length - i);
          i = line.length;
        }
      }
    }
    out += cleaned + '\n';
  }
  return out;
}

/** Files where a literal colour is correct — each with the reason. */
const HEX_ALLOW = new Set([
  'src/components/brand/dokan-mark.tsx', // brand SVG gradient stops
  'src/lib/contrast.ts', // contrast maths constants
  'src/lib/floor-plan-image.ts', // canvas 2D fillStyle needs literals
  'src/lib/types.ts', // DEFAULT_PRIMARY_COLOR (DB default)
  'src/app/manifest.ts', // PWA manifest colours must be literal
  'src/app/[projectSlug]/manifest.webmanifest/route.ts', // per-store customer manifest: same reason
  'src/app/global-error.tsx', // self-contained inline styles (no tokens available)
  'src/app/onboarding/page.tsx', // brand-colour palette data
  'src/app/api/super-admin/create-project/route.ts', // DB default primary_color
  'src/app/dashboard/tables/tables-client.tsx', // QR generator + standalone printable HTML
  'src/components/dashboard/table-session-drawer.tsx', // bill QR: qrcode paints into a 2D canvas, tokens are not resolvable there
]);

const rules = [
  {
    id: 'hex',
    test: (file, line) =>
      /#[0-9a-fA-F]{3,8}\b/.test(line) &&
      !HEX_ALLOW.has(file) &&
      !(file === TOKENS && /^\s*--[\w-]+\s*:\s*#/.test(line)) &&
      !/themeColor:\s*['"]#/.test(line),
    why: 'hard-coded colour (use a token)',
  },
  {
    id: 'gradient',
    test: (_, line) =>
      /bg-gradient|(linear|radial|conic)-gradient/.test(line) &&
      !/maskImage|WebkitMaskImage|transparent, black|rgba\(255, 255, 255/.test(line),
    why: 'gradient',
  },
  {
    id: 'physical',
    test: (_, line) => /\b(ml|mr|pl|pr|text-left|text-right|rounded-l|rounded-r)-/.test(line),
    why: 'physical direction class (use logical)',
  },
  {
    id: 'letter-spacing',
    test: (_, line) => /letter-spacing\s*:\s*-/.test(line),
    why: 'negative letter-spacing',
  },
  {
    id: 'font-weight',
    // Almarai ships exactly two faces: 400 and 700. Any other weight is silently rounded by the
    // browser (600→700, 500→400), so a class that asks for it is a lie the design system pays for.
    // This rule exists so the next font-weight-600 never ships unnoticed.
    test: (_, line) =>
      /\bfont-(thin|extralight|light|medium|semibold|extrabold|black)\b/.test(line) ||
      /font-weight:\s*(100|200|300|500|600|800|900)\b/.test(line),
    why: 'weight Almarai does not ship (400 / 700 only)',
  },
  {
    id: 'english-leak',
    test: (_, line) => /\bTODAY\b|TABLE-/.test(line),
    why: 'English label leaked into the UI',
  },
  {
    id: 'spelling',
    test: (_, line) => /تيليقرام|حالياً/.test(line),
    why: 'spelling (تيليجرام / حاليًا)',
  },
  {
    id: 'currency',
    test: (_, line) => /\$\{currency\}/.test(line) && /formatMoney|moneyParts/.test(line),
    why: 'manual currency concatenation',
  },
];

// ── Shape lock (app-wide): every radius comes from the stated scale ──────────
// Stated scale: xs 4 · sm 6 · md 10 · lg 14 · xl 20 · full. The decorative phone
// bezel on the landing hero (2.25rem) is rem, not px, and stays bespoke.
const RADIUS_SCALE = new Set([4, 6, 10, 14, 20]);
const RADIUS_PX = /\brounded(?:-[a-z]{1,2})?-\[(\d+(?:\.\d+)?)px\]/;
const RADIUS_KEYWORD = /\brounded(?:-[a-z]{1,2})?-(sm|md|lg|xl|2xl|3xl)\b/;

// ── Label lock (app-wide): one phrasing per intent ──────────────────────────
// Matched only when the phrase IS the label (a standalone string literal or JSX
// text node) — not inside a sentence like «تمت الإضافة إلى السلة».
const LABEL_SYNONYMS = [
  ['إضافة للسلة', 'أضف إلى السلة'],
  ['أضف للسلة', 'أضف إلى السلة'],
  ['إضافة إلى السلة', 'أضف إلى السلة'],
  ['احفظ', 'حفظ'],
  ['موافق', 'تأكيد'],
].map(([banned, canonical]) => {
  const esc = banned.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return { banned, canonical, re: new RegExp("(['\"`])" + esc + "\\1|>\\s*" + esc + "\\s*<") };
});

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

let failures = 0;
const fail = (file, i, id, why, line) => {
  failures++;
  console.error(`${file}:${i + 1}  [${id}] ${why}\n    ${line.trim().slice(0, 140)}`);
};

for (const file of files) {
  const raw = readFileSync(file, 'utf8');
  const original = raw.split('\n');
  stripComments(raw)
    .split('\n')
    .forEach((line, i) => {
      for (const rule of rules) {
        if (rule.test(file, line)) fail(file, i, rule.id, rule.why, original[i]);
      }

      const px = line.match(RADIUS_PX);
      if (px && !RADIUS_SCALE.has(parseFloat(px[1]))) {
        fail(file, i, 'radius-scale', 'radius outside the stated scale (xs4/sm6/md10/lg14/xl20)', original[i]);
      }
      if (RADIUS_KEYWORD.test(line)) {
        fail(file, i, 'radius-keyword', 'raw Tailwind radius keyword bypasses the token scale', original[i]);
      }
      for (const { banned, canonical, re } of LABEL_SYNONYMS) {
        if (re.test(line)) fail(file, i, 'label-synonym', `«${banned}» — use «${canonical}»`, original[i]);
      }
      // The emoji ban targets rendered UI chrome (.tsx). Message/notification
      // CONTENT (push titles, Telegram replies) is chat-native, which the skill
      // explicitly allows — those live in .ts and stay exempt.
      if (file.endsWith('.tsx') && EMOJI.test(line)) fail(file, i, 'emoji', 'emoji in UI', original[i]);
    });
}

// Tailwind content-source guard: docs and source alike (the prose that poisoned the build).
for (const file of [...files, ...docFiles]) {
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (WILDCARD_UTILITY.test(line)) {
        fail(file, i, 'wildcard-class', 'class literal with * in brackets — Tailwind emits invalid CSS', line);
      }
    });
}

if (failures) {
  console.error(`\n✗ ${failures} design-gate violation(s)`);
  process.exit(1);
}
console.log(`✓ design gates clean (${files.length} files, token file ${TOKENS} scanned with token-def exemption)`);
