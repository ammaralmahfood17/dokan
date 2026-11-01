// Regenerate the landing's proof screenshot from the live customer menu.
// Usage: node scripts/capture-demo-menu.mjs [url]
import { chromium } from 'playwright';

const url = process.argv[2] || 'http://localhost:3000/estikana/menu/table-1';
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome' });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  locale: 'ar-BH',
});
await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(600);
// The Next dev indicator sits bottom-inline-start; the phone crop ends above it.
await page.screenshot({ path: 'public/demo/menu.png', clip: { x: 0, y: 0, width: 390, height: 760 } });
await browser.close();
console.log('wrote public/demo/menu.png');
