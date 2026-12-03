// Final authed verification on the dev server: axe across all merchant screens + the new CTAs.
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
const email = `ux-final-${Date.now()}@dokan.test`;
const PW = 'E2e-test-123!';
const out = {};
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
  await admin.rpc('provision_auth_user', { p_email: email, p_password: PW, p_full_name: 'UX Final', p_email_confirm: true });
  const pub = createClient(SUPA, envVar('NEXT_PUBLIC_SUPABASE_ANON_KEY'), { auth: { persistSession: false } });
  const { data: s } = await pub.auth.signInWithPassword({ email, password: PW });
  const ref = new URL(SUPA).hostname.split('.')[0];
  browser = await chromium.launch({ executablePath: '/usr/sbin/google-chrome-stable' });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar' });
  await ctx.addCookies([{ name: `sb-${ref}-auth-token`, value: JSON.stringify(s.session), domain: HOST, path: '/' }]);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/onboarding`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: 'التالي' }).first().click(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'التالي' }).first().click(); await page.waitForTimeout(400);
  // Seed the starter coffee menu so product cards (and their headings) actually render.
  await page.getByRole('button', { name: /^مقهى/ }).first().click().catch(() => {});
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /أنشئ متجرك/ }).first().click();
  await page.waitForURL(/dashboard/, { timeout: 40000 }).catch(() => {});
  await page.waitForTimeout(1500);

  for (const [k, u] of [['dashboard', '/dashboard'], ['pos', '/dashboard/pos'], ['orders', '/dashboard/orders'], ['products', '/dashboard/products'], ['tables', '/dashboard/tables'], ['analytics', '/dashboard/analytics'], ['kitchen', '/dashboard/kitchen'], ['settings', '/dashboard/settings']]) {
    await page.goto(BASE + u, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
    const extra = await page.evaluate(() => ({
      emptyCta: [...document.querySelectorAll('.empty a, .empty button')].map((e) => e.innerText.trim()).filter(Boolean),
      headings: [...document.querySelectorAll('h1,h2,h3')].map((h) => h.tagName),
    }));
    out[k] = { violations: axe.violations.map((v) => `${v.id}:${v.impact}:${v.nodes.length}`), ...extra };
    await page.screenshot({ path: `/home/ammar/.hermes/cache/scratch/ux/final-${k}.png`, fullPage: k === 'dashboard' });
    console.log(k, JSON.stringify(out[k]));
  }
} catch (e) { out.fatal = String(e).slice(0, 300); console.error('FATAL', e); }
finally {
  if (browser) await browser.close().catch(() => {});
  try { await cleanup(email); out.cleaned = true; } catch (e) { out.cleaned = String(e).slice(0, 200); }
  fs.writeFileSync('ux-final.json', JSON.stringify(out, null, 1));
  console.log('cleaned', out.cleaned);
}
