/**
 * Design-system grep gates (v2.0 §7).
 *
 * Scope: the surfaces rebuilt in the redesign (public pages, menu, UI primitives
 * and the owner shell). Legacy screens are migrated wave by wave; widening this
 * list is the migration plan, not a switch to flip.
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
const TOKENS = 'src/app/globals.css';

function walk(path, out = []) {
  if (!statSync(path).isDirectory()) {
    if (/\.(tsx?|css)$/.test(path)) out.push(path);
    return out;
  }
  for (const entry of readdirSync(path)) walk(join(path, entry), out);
  return out;
}

const files = ROOTS.flatMap((r) => walk(r)).filter((f) => !f.endsWith('.test.tsx'));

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

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

let failures = 0;
for (const file of files) {
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    for (const rule of rules) {
      if (rule.test(line)) {
        failures++;
        console.error(`${file}:${i + 1}  [${rule.id}] ${rule.why}\n    ${line.trim().slice(0, 140)}`);
      }
    }
    if (EMOJI.test(line) && !line.trim().startsWith('//')) {
      failures++;
      console.error(`${file}:${i + 1}  [emoji] emoji in UI\n    ${line.trim().slice(0, 140)}`);
    }
  });
}

if (failures) {
  console.error(`\n✗ ${failures} design-gate violation(s)`);
  process.exit(1);
}
console.log(`✓ design gates clean (${files.length} files, token file ${TOKENS} excluded)`);
