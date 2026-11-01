// W0 baseline capture: public surfaces at four widths. Writes docs/redesign/baseline/*.png
// Usage: node scripts/redesign-baseline.mjs [outDir]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const OUT = process.argv[2] || 'docs/redesign/baseline';
// E2E_BASE_URL is the documented env (same name the e2e suite reads).
const BASE = process.env.E2E_BASE_URL || 'http://localhost:3000';
const ROUTES = [
  ['landing', '/'],
  ['menu', '/estikana/menu/table-1'],
  ['store-home', '/estikana'],
  ['login', '/login'],
  ['register', '/register'],
  ['not-found', '/this-page-does-not-exist'],
];
const WIDTHS = [390, 768, 1024, 1440];

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome' });
const report = [];
for (const [name, route] of ROUTES) {
  for (const width of WIDTHS) {
    const page = await browser.newPage({ viewport: { width, height: width < 700 ? 844 : 900 }, locale: 'ar-BH' });
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    let status = 0;
    try {
      const res = await page.goto(BASE + route, { waitUntil: 'networkidle', timeout: 45000 });
      status = res?.status() ?? 0;
      await page.waitForTimeout(400);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const file = path.join(OUT, `${name}-${width}.png`);
      await page.screenshot({ path: file, fullPage: true });
      report.push({ name, width, status, overflow, errors: errors.length, file });
    } catch (e) {
      report.push({ name, width, status, error: String(e).slice(0, 200) });
    }
    await page.close();
  }
}
await browser.close();
console.log(JSON.stringify(report, null, 1));
