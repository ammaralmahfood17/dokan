/**
 * Font-delivery gate. Proves, from a real browser, the properties the typeface
 * decision depends on today (identity 2026-12-21: IBM Plex Sans Arabic for body,
 * Alexandria for display — two self-hosted SIL OFL 1.1 families, see
 * docs/adr/0007-font-delivery.md):
 *
 *   1. No request ever goes to fonts.googleapis.com / fonts.gstatic.com. The face
 *      is SELF-HOSTED: the build must never depend on a third-party font host, and
 *      `check-hermetic-build.mjs` exists because fetching at build time broke CI twice.
 *   2. Every .woff2 that IS fetched comes from our own /fonts/ directory — and the
 *      Arabic files of both families are preloaded, because the LCP element is a
 *      heading in Alexandria and the body copy is IBM Plex Sans Arabic.
 *      Under the previous licence a .woff2 at any URL was a breach; under OFL it is
 *      the intended design, so the assertion is "ours, and preloaded", not "none".
 *   3. Every text node resolves to "IBM Plex Sans Arabic" or "Alexandria" — the TWO
 *      families the product ships. A serif or system face sneaking into a CSS
 *      variable shows up here as a computed family we do not ship.
 *
 * Run: E2E_BASE_URL=http://localhost:3100 node scripts/check-font-delivery.mjs
 */
import { chromium } from 'playwright';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3000';
const PATHS = (process.env.E2E_FONT_PATHS || '/login').split(',');
const FAMILY = /(ibm plex sans arabic|alexandria)/i;
// Both shipped families live in /fonts/ under these prefixes. Anything else is off-budget.
const SHIPPED = /\/fonts\/(ibm-plex-sans-arabic-|alexandria-)/;

const browser = await chromium.launch();
let ok = true;

for (const p of PATHS) {
  const page = await browser.newPage();
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));

  await page.goto(`${BASE}${p}`, { waitUntil: 'load' });
  await page.waitForTimeout(1500); // let the unicode-range fetches settle

  const google = requests.filter((u) => /fonts\.(googleapis|gstatic)\.com/.test(u));
  const woff2 = requests.filter((u) => /\.woff2?(\?|$)/i.test(u));
  const offOrigin = woff2.filter((u) => !u.startsWith(BASE) || !SHIPPED.test(u));
  const familiesUsed = await page.evaluate(() => {
    const out = new Set();
    for (const el of document.querySelectorAll('body *')) {
      const f = getComputedStyle(el).fontFamily;
      if (f) out.add(f);
    }
    return [...out];
  });

  const preloaded = await page.evaluate(() =>
    [...document.querySelectorAll('link[rel="preload"][as="font"]')].map((l) => l.getAttribute('href')),
  );

  console.log(`\n--- ${p} ---`);
  console.log('  requests to Google fonts :', google.length);
  console.log('  .woff2 fetched           :', woff2.length, woff2.map((u) => u.replace(BASE, '')));
  console.log('  .woff2 off our /fonts/   :', offOrigin.length);
  console.log('  font preloads            :', preloaded);
  console.log('  distinct font-families   :', familiesUsed.length);
  for (const f of familiesUsed) console.log('     ·', f);

  // Only text the USER reads matters. Third-party widgets (sonner's toast portal,
  // injected overlays) carry their own inline stacks; we style them explicitly
  // rather than rewriting their shadow DOM. So judge visible text nodes only.
  const offFamily = await page.evaluate((familySource) => {
    const family = new RegExp(familySource, 'i');
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent || '').trim();
      if (!text) continue;
      const f = getComputedStyle(n.parentElement).fontFamily;
      if (!family.test(f)) {
        out.push({
          text: text.slice(0, 40),
          family: f.slice(0, 60),
          where: n.parentElement.tagName.toLowerCase(),
        });
      }
    }
    return out;
  }, FAMILY.source);
  await page.close();

  const pass =
    google.length === 0 &&
    offOrigin.length === 0 &&
    woff2.length > 0 &&
    preloaded.some((h) => /ibm-plex-sans-arabic-arabic-400\.woff2$/.test(h || '')) &&
    preloaded.some((h) => /alexandria-arabic\.woff2$/.test(h || '')) &&
    offFamily.length === 0;
  if (!pass) {
    console.log(
      `  FAIL — google:${google.length} offOrigin:${offOrigin.length} woff2:${woff2.length} ` +
        `preload:${preloaded.length} offFamily:${offFamily.length} ${JSON.stringify(offFamily.slice(0, 3))}`,
    );
  } else console.log('  PASS');
  ok = ok && pass;
}

await browser.close();
console.log(ok ? '\nPASS: self-hosted, preloaded, both families.' : '\nFAIL');
process.exit(ok ? 0 : 1);
