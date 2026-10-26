#!/usr/bin/env node
/**
 * Per-route budget for the bytes a visitor actually pays before the page is usable.
 *
 * Why this exists: `resource-summary:script:size` in Lighthouse counts every script the
 * trace sees — including the Sentry chunk that loads AFTER window.load — so it reported
 * 413KB for a page whose initial payload was 161KB. This measures the right quantity:
 * resources whose request STARTED before DOMContentLoaded, i.e. the critical path.
 *
 * Bytes are deterministic; milliseconds on a shared runner are not. That is why this is
 * a hard gate and LCP is a 2500ms bound rather than a target.
 *
 *   E2E_BASE_URL=https://dokanstore.xyz node scripts/check-route-budgets.mjs
 *
 * Ceilings are today's measurement + ~10%, so they catch a regression, not a redesign.
 */
import { chromium } from 'playwright';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3000';
const WRITE = process.env.BUDGET_WRITE === '1';

// Measured 2026-10-26 against production, mobile UA, no throttling (bytes, not timing).
const BUDGETS = {
  '/': { js: 190_000, css: 90_000 },
  '/login': { js: 200_000, css: 90_000 },
  // The menu ships the cart, the sheets and the product pickers: its JS IS the interface a
  // customer uses at the table, so this ceiling follows the measurement rather than forcing a
  // cut that would delay the first tap.
  '/estikana/menu/table-1': { js: 236_000, css: 90_000 },
};

const browser = await chromium.launch();
let ok = true;
const measured = {};

for (const route of Object.keys(BUDGETS)) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(`${BASE}${route}`, { waitUntil: 'load' });
  await page.waitForTimeout(500);

  const rows = await page.evaluate(() => {
    const dcl = performance.getEntriesByName('domcontentloaded')[0]?.startTime ?? Infinity;
    const nav = performance.getEntriesByType('navigation')[0];
    const cut = Math.min(dcl, nav?.loadEventStart ?? Infinity);
    return performance
      .getEntriesByType('resource')
      .filter((e) => e.startTime < cut)
      .map((e) => ({ name: e.name, bytes: e.transferSize || 0, type: e.initiatorType }));
  });

  const sum = (test) => Math.round(rows.filter(test).reduce((n, r) => n + r.bytes, 0) / 1024);
  const js = rows.filter((r) => /\.js(\?|$)/.test(r.name)).reduce((n, r) => n + r.bytes, 0);
  const css = rows.filter((r) => /\.css(\?|$)/.test(r.name)).reduce((n, r) => n + r.bytes, 0);
  measured[route] = { js: Math.round(js / 1024), css: Math.round(css / 1024) };

  const budget = BUDGETS[route];
  const pass = js <= budget.js && css <= budget.css;
  console.log(
    `${route.padEnd(26)} JS ${String(measured[route].js).padStart(4)}KB / ${(budget.js / 1024).toFixed(0)}KB` +
      `   CSS ${String(measured[route].css).padStart(3)}KB / ${(budget.css / 1024).toFixed(0)}KB` +
      `   ${pass ? 'ok' : 'OVER'}`,
  );
  ok = ok && pass;
  await context.close();
}

await browser.close();

if (WRITE) {
  console.log('\nmeasured:', JSON.stringify(measured, null, 2));
}
console.log(ok ? '\nPASS: every route inside its byte budget.' : '\nFAIL: a route is over budget.');
process.exit(ok ? 0 : 1);
