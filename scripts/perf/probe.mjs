#!/usr/bin/env node
// Throttled probe of a DEPLOYED page: prints TTFB, paint timings, LCP, bytes by resource type and the
// heaviest resources. Localhost/Lighthouse numbers do not transfer to a CDN-served origin; this does.
//
//   node scripts/nextjs-web-probe.mjs https://example.com/ [--desktop]
//
// Requires `playwright` in the project (or a global install). Falls back to the system Chrome when
// PLAYWRIGHT_CHROMIUM is not set — pass CHROME_PATH to point at another binary.
import { chromium } from 'playwright';

const url = process.argv[2];
if (!url) {
  console.error('usage: node nextjs-web-probe.mjs <url> [--desktop]');
  process.exit(1);
}
const desktop = process.argv.includes('--desktop');

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/sbin/google-chrome-stable',
});
const context = await browser.newContext(
  desktop
    ? { viewport: { width: 1440, height: 900 } }
    : {
        viewport: { width: 375, height: 812 },
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      }
);
const page = await context.newPage();

if (!desktop) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
}

await page.goto(url, { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(2500); // let LCP settle

const data = await page.evaluate(() => {
  const nav = performance.getEntriesByType('navigation')[0];
  const paint = Object.fromEntries(
    performance.getEntriesByType('paint').map((p) => [p.name, Math.round(p.startTime)])
  );
  const res = performance.getEntriesByType('resource').map((r) => ({
    name: r.name.split('/').pop().slice(0, 60),
    type: r.initiatorType,
    bytes: r.transferSize || 0,
    ms: Math.round(r.duration),
  }));
  const byType = {};
  for (const r of res) byType[r.type] = (byType[r.type] || 0) + r.bytes;
  const lcp = performance.getEntriesByType('largest-contentful-paint');
  return {
    ttfbMs: Math.round(nav.responseStart),
    domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd),
    loadMs: Math.round(nav.loadEventEnd),
    paint,
    lcpMs: lcp.length ? Math.round(lcp[lcp.length - 1].startTime) : null,
    kbByType: Object.fromEntries(Object.entries(byType).map(([k, v]) => [k, Math.round(v / 1024)])),
    totalKB: Math.round(res.reduce((a, r) => a + r.bytes, 0) / 1024),
    heaviest: res.sort((a, b) => b.bytes - a.bytes).slice(0, 10),
  };
});

console.log(JSON.stringify({ url, profile: desktop ? 'desktop' : 'mobile-4g-x4cpu', ...data }, null, 1));
await browser.close();
