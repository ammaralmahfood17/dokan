// UX/a11y sweep over the live public pages of dokanstore.xyz
import { chromium, devices } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import fs from 'node:fs';

const PAGES = [
  ['landing', 'https://dokanstore.xyz/'],
  ['login', 'https://dokanstore.xyz/login'],
  ['register', 'https://dokanstore.xyz/register'],
  ['reset-password', 'https://dokanstore.xyz/reset-password'],
  ['terms', 'https://dokanstore.xyz/terms'],
  ['privacy', 'https://dokanstore.xyz/privacy'],
];

const results = {};
const browser = await chromium.launch({ executablePath: '/usr/sbin/google-chrome-stable' });

for (const [vpName, vp] of Object.entries({
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport: { width: 390, height: 844 }, ...devices['iPhone 13'] },
})) {
  const ctx = await browser.newContext(vp);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + String(e).slice(0, 200)));

  for (const [name, url] of PAGES) {
    const key = `${name}@${vpName}`;
    errors.length = 0;
    let axe = null;
    try {
      const resp = await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 });
      await page.waitForTimeout(1200);
      axe = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
        .analyze();
      const metrics = await page.evaluate(() => {
        const vw = innerWidth;
        const over = [...document.querySelectorAll('body *')]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && (r.right > vw + 2 || r.left < -2);
          })
          .slice(0, 8)
          .map((el) => ({ tag: el.tagName, cls: (el.className || '').toString().slice(0, 60), r: Math.round(el.getBoundingClientRect().right) }));
        const small = [...document.querySelectorAll('a,button,[role=button],input,select,textarea,summary')]
          .map((el) => { const r = el.getBoundingClientRect(); return { t: (el.innerText || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 40), w: Math.round(r.width), h: Math.round(r.height) }; })
          .filter((x) => x.w > 0 && x.h > 0 && (x.w < 44 || x.h < 44));
        const tiny = [...document.querySelectorAll('p,span,a,li,label,small,dt,dd')]
          .filter((el) => el.childElementCount === 0 && el.textContent.trim().length > 3)
          .map((el) => parseFloat(getComputedStyle(el).fontSize))
          .filter((n) => n > 0 && n < 12);
        return {
          title: document.title,
          h1: [...document.querySelectorAll('h1')].map((h) => h.innerText.trim()),
          headingCount: document.querySelectorAll('h1,h2,h3').length,
          scrollW: document.documentElement.scrollWidth,
          overflow: over,
          smallTargets: small.length,
          smallTargetSamples: small.slice(0, 6),
          tinyTextCount: tiny.length,
          tinyTextMin: tiny.length ? Math.min(...tiny) : null,
          lang: document.documentElement.lang,
          dir: document.documentElement.dir,
        };
      });
      results[key] = {
        status: resp?.status(),
        violations: axe.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, n: v.nodes.length, nodes: v.nodes.slice(0, 3).map((n) => ({ t: n.target.join(' '), h: n.html.slice(0, 200), msg: n.failureSummary?.slice(0, 200) })) })),
        passes: axe.passes.length,
        incomplete: axe.incomplete.length,
        metrics,
        consoleErrors: [...errors].slice(0, 6),
      };
      console.log(`[${key}] ${resp?.status()} violations=${axe.violations.length} smallTargets=${metrics.smallTargets} tinyText=${metrics.tinyTextCount} errs=${errors.length}`);
    } catch (e) {
      results[key] = { error: String(e).slice(0, 300) };
      console.log(`[${key}] ERROR ${String(e).slice(0, 160)}`);
    }
  }
  await ctx.close();
}
await browser.close();
fs.writeFileSync('ux-audit-public.json', JSON.stringify(results, null, 1));
console.log('WROTE ux-audit-public.json');
