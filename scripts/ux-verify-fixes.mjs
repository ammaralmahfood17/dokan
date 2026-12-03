// Verify the UX fixes on a local dev server (default http://localhost:3000).
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.VERIFY_BASE || 'http://localhost:3000';
const HOST = new URL(BASE).hostname;
const envVar = (n) => {
  const raw = fs.readFileSync(path.resolve('.env.local'), 'utf-8');
  return raw.match(new RegExp(`^${n}\\s*=\\s*(.+)$`, 'm'))[1].trim().replace(/^["']|["']$/g, '');
};
const SUPA = envVar('NEXT_PUBLIC_SUPABASE_URL');
const admin = createClient(SUPA, envVar('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const email = `ux-verify-${Date.now()}@dokan.test`;
const PW = 'E2e-test-123!';
const out = { base: BASE, email, checks: [] };
let browser;

async function cleanup(email) {
  const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const uid = data?.users.find((u) => u.email === email)?.id ?? null;
  let pid = null;
  if (uid) { const r = await admin.from('staff_members').select('project_id').eq('user_id', uid); pid = r.data?.[0]?.project_id ?? null; }
  if (pid) {
    const { data: orders } = await admin.from('orders').select('id').eq('project_id', pid);
    for (const o of orders ?? []) await admin.from('order_items').delete().eq('order_id', o.id);
    for (const t of ['service_requests', 'order_audit_logs', 'daily_order_counters', 'order_sequences', 'orders', 'push_subscriptions', 'subscription_payments', 'tables', 'products', 'categories', 'staff_members', 'telegram_links']) await admin.from(t).delete().eq('project_id', pid);
    await admin.from('projects').delete().eq('id', pid);
  }
  if (uid) await admin.auth.admin.deleteUser(uid);
}

try {
  await admin.rpc('provision_auth_user', { p_email: email, p_password: PW, p_full_name: 'UX Verify', p_email_confirm: true });
  const pub = createClient(SUPA, envVar('NEXT_PUBLIC_SUPABASE_ANON_KEY'), { auth: { persistSession: false } });
  const { data: s } = await pub.auth.signInWithPassword({ email, password: PW });
  const ref = new URL(SUPA).hostname.split('.')[0];
  browser = await chromium.launch({ executablePath: '/usr/sbin/google-chrome-stable' });

  for (const [label, vp] of [['desktop-1440', { width: 1440, height: 900 }], ['tablet-1024', { width: 1024, height: 768 }], ['phone-390', { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport: vp, locale: 'ar' });
    await ctx.addCookies([{ name: `sb-${ref}-auth-token`, value: JSON.stringify(s.session), domain: HOST, path: '/' }]);
    const page = await ctx.newPage();

    await page.goto(`${BASE}/onboarding`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);
    if (page.url().includes('onboarding')) {
      await page.getByRole('button', { name: 'التالي' }).first().click(); await page.waitForTimeout(500);
      // check the hex input label on step 2
      const hex = await page.evaluate(() => {
        const el = document.querySelector('input[maxlength="7"]');
        if (!el) return null;
        const ax = { aria: el.getAttribute('aria-label'), id: el.id, labels: el.labels ? el.labels.length : 0 };
        return ax;
      });
      out.checks.push({ check: 'onboarding-hex-labeled', viewport: label, hex });
      const axe2 = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      out.checks.push({ check: 'onboarding-step2-axe', viewport: label, violations: axe2.violations.map((v) => v.id + ':' + v.impact) });
      await page.getByRole('button', { name: 'التالي' }).first().click(); await page.waitForTimeout(500);
      await page.getByRole('button', { name: /أنشئ متجرك/ }).first().click();
      await page.waitForURL(/dashboard/, { timeout: 40000 }).catch(() => {});
    }
    await page.waitForTimeout(1500);

    // dashboard progress fraction
    const dash = await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1800);
    const prog = await page.evaluate(() => {
      const bar = document.querySelector('[role="progressbar"]');
      const p = bar?.parentElement?.parentElement?.innerText ?? '';
      return { aria: bar?.getAttribute('aria-label'), valuetext: bar?.getAttribute('aria-valuetext'), line: p.replace(/\s+/g, ' ').slice(0, 60) };
    });
    out.checks.push({ check: 'dashboard-progress', viewport: label, prog });
    await page.screenshot({ path: `/home/ammar/.hermes/cache/scratch/ux/fix-dashboard-${label}.png` });

    // POS order-type control
    await page.goto(`${BASE}/dashboard/pos`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(2000);
    const pos = await page.evaluate(() => {
      const groups = [...document.querySelectorAll('[aria-label="نوع الطلب"]')].map((g) => {
        const r = g.getBoundingClientRect();
        return { display: getComputedStyle(g).display, visible: r.height > 0 && r.width > 0, h: Math.round(r.height) };
      });
      const visible = groups.filter((g) => g.visible).length;
      const tableBtn = [...document.querySelectorAll('button')].some((b) => b.getBoundingClientRect().height > 0 && b.innerText.trim() === 'طاولة');
      return { groups, visibleCount: visible, hasVisibleTableOption: tableBtn };
    });
    out.checks.push({ check: 'pos-order-type', viewport: label, pos });
    await page.screenshot({ path: `/home/ammar/.hermes/cache/scratch/ux/fix-pos-${label}.png` });

    // kitchen contrast + settings disabled field
    await page.goto(`${BASE}/dashboard/kitchen`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    const axeK = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    out.checks.push({ check: 'kitchen-axe', viewport: label, violations: axeK.violations.map((v) => v.id + ':' + v.impact + ':' + v.nodes.length) });

    await page.goto(`${BASE}/dashboard/settings`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    const dis = await page.evaluate(() => {
      const el = document.querySelector('#store-slug');
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { disabled: el.disabled, bg: cs.backgroundColor, color: cs.color, cursor: cs.cursor };
    });
    out.checks.push({ check: 'settings-disabled-input', viewport: label, dis });
    await ctx.close();
  }

  // public landing: skip links + FAQ target
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar' });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const land = await page.evaluate(() => ({
    skipLinks: [...document.querySelectorAll('a[href^="#main"]')].length,
    faqHeights: [...document.querySelectorAll('summary')].map((s) => Math.round(s.getBoundingClientRect().height)),
    navs: [...document.querySelectorAll('nav')].map((n) => n.getAttribute('aria-label')),
  }));
  const axeL = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'best-practice']).analyze();
  out.checks.push({ check: 'landing', land, violations: axeL.violations.map((v) => v.id + ':' + v.impact) });
  await ctx.close();
} catch (e) {
  out.fatal = String(e).slice(0, 400);
  console.error('FATAL', e);
} finally {
  if (browser) await browser.close().catch(() => {});
  try { await cleanup(email); out.cleaned = true; } catch (e) { out.cleaned = String(e).slice(0, 200); }
  fs.writeFileSync('ux-verify.json', JSON.stringify(out, null, 1));
  for (const c of out.checks) console.log(JSON.stringify(c));
  console.log('cleaned', out.cleaned);
}
