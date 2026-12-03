// Verify the six remaining fixes on a local server.
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const BASE = process.env.VERIFY_BASE || 'http://localhost:3000';
const HOST = new URL(BASE).hostname;
const OUT = '/home/ammar/.hermes/cache/scratch/ux';
const envVar = (n) => {
  const raw = fs.readFileSync(path.resolve('.env.local'), 'utf-8');
  return raw.match(new RegExp(`^${n}\\s*=\\s*(.+)$`, 'm'))[1].trim().replace(/^["']|["']$/g, '');
};
const SUPA = envVar('NEXT_PUBLIC_SUPABASE_URL');
const admin = createClient(SUPA, envVar('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const PW = 'E2e-test-123!';
const stamp = Date.now();
const email = `ux-six-${stamp}@dokan.test`;
const superEmail = `ux-six-sa-${stamp}@dokan.test`;
const out = {};
let browser;

async function cookie(em) {
  const p = createClient(SUPA, envVar('NEXT_PUBLIC_SUPABASE_ANON_KEY'), { auth: { persistSession: false } });
  const { data } = await p.auth.signInWithPassword({ email: em, password: PW });
  const ref = new URL(SUPA).hostname.split('.')[0];
  return { name: `sb-${ref}-auth-token`, value: JSON.stringify(data.session), domain: HOST, path: '/' };
}
async function cleanup() {
  for (const em of [email, superEmail]) {
    const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const uid = data?.users.find((u) => u.email === em)?.id ?? null;
    if (!uid) continue;
    await admin.from('super_admins').delete().eq('user_id', uid);
    const r = await admin.from('staff_members').select('project_id').eq('user_id', uid);
    for (const row of r.data ?? []) {
      const pid = row.project_id;
      const { data: orders } = await admin.from('orders').select('id').eq('project_id', pid);
      for (const o of orders ?? []) await admin.from('order_items').delete().eq('order_id', o.id);
      for (const t of ['service_requests', 'order_audit_logs', 'daily_order_counters', 'order_sequences', 'orders', 'push_subscriptions', 'subscription_payments', 'tables', 'products', 'categories', 'staff_members', 'telegram_links', 'table_sessions']) {
        await admin.from(t).delete().eq('project_id', pid);
      }
      await admin.from('projects').delete().eq('id', pid);
    }
    await admin.auth.admin.deleteUser(uid);
  }
}
const sha = (page) => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();

try {
  await admin.rpc('provision_auth_user', { p_email: email, p_password: PW, p_full_name: 'UX Six', p_email_confirm: true });
  await admin.rpc('provision_auth_user', { p_email: superEmail, p_password: PW, p_full_name: 'UX Six SA', p_email_confirm: true });
  const { data: users } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  await admin.from('super_admins').insert({ user_id: users.users.find((u) => u.email === superEmail).id });

  browser = await chromium.launch({ executablePath: '/usr/sbin/google-chrome-stable' });

  // 1) error pages
  const pubCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar' });
  const pp = await pubCtx.newPage();
  for (const [k, u] of [['f1-404', '/this-page-does-not-exist'], ['f2-expired', '/subscription-expired'], ['f3-unavailable', '/store-unavailable']]) {
    await pp.goto(BASE + u, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await pp.waitForTimeout(1800);
    const axe = await sha(pp);
    const m = await pp.evaluate(() => {
      const cta = [...document.querySelectorAll('a')].find((a) => a.innerText.includes('العودة للرئيسية'));
      return { main: document.querySelectorAll('main').length, ctaH: cta ? Math.round(cta.getBoundingClientRect().height) : null };
    });
    out[k] = { ...m, violations: axe.violations.map((v) => v.id) };
    await pp.screenshot({ path: path.join(OUT, `${k}.png`) });
    console.log(k, JSON.stringify(out[k]));
  }
  await pubCtx.close();

  // 2) authed screens
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar' });
  await ctx.addCookies([await cookie(email)]);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/onboarding`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(1200);
  await page.fill('#name', 'مقهى الستة');
  await page.getByRole('button', { name: 'التالي' }).first().click(); await page.waitForTimeout(450);
  await page.getByRole('button', { name: 'التالي' }).first().click(); await page.waitForTimeout(450);
  await page.getByRole('button', { name: /^مقهى/ }).first().click().catch(() => {});
  await page.getByRole('button', { name: /أنشئ متجرك/ }).first().click();
  await page.waitForURL(/dashboard/, { timeout: 40000 });
  const uid = users.users.find((u) => u.email === email).id;
  const srow = await admin.from('staff_members').select('project_id').eq('user_id', uid);
  const pid = srow.data[0].project_id;
  const { data: tables } = await admin.from('tables').insert([
    { project_id: pid, number: 1, slug: 't1', qrcode: crypto.randomUUID(), is_active: true },
  ]).select('id');
  const { data: order } = await admin.from('orders').insert({
    project_id: pid, order_number: 101, status: 'pending', total_amount: 2.7, type: 'dinein',
    table_id: tables[0].id, payment_method: 'cash', paid_at: new Date().toISOString(),
  }).select('id').single();
  await admin.from('order_items').insert({ order_id: order.id, product_name: 'إسبريسو', quantity: 2, unit_price: 0.9, addons: [] });

  // settings: single browser-push control
  await page.goto(`${BASE}/dashboard/settings`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(2500);
  const settings = await page.evaluate(() => ({
    browserToggles: [...document.querySelectorAll('[aria-label="إشعارات المتصفح"]')].length,
    telegramToggles: [...document.querySelectorAll('[aria-label="إشعارات تيليجرام"]')].length,
  }));
  out.f4_settings = settings;
  console.log('f4-settings', JSON.stringify(settings));

  // tables toolbar heights
  await page.goto(`${BASE}/dashboard/tables`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(2500);
  const toolbar = await page.evaluate(() => [...document.querySelectorAll('button')]
    .map((b) => ({ t: (b.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 20), h: Math.round(b.getBoundingClientRect().height) }))
    .filter((x) => x.t && x.h > 0));
  out.f5_toolbar = toolbar.slice(0, 10);
  console.log('f5-toolbar', JSON.stringify(out.f5_toolbar));

  // drawer metrics alignment
  await page.getByRole('button', { name: 'الطاولات و QR' }).first().click().catch(() => {});
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'الجلسة' }).first().click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(OUT, 'f6-drawer.png') });
  const align = await page.evaluate(() => {
    const d = document.querySelector('[role="dialog"]');
    if (!d) return null;
    const metrics = [...d.querySelectorAll('p')].filter((p) => p.dir === 'ltr' && p.innerText.includes('BHD'));
    return metrics.map((p) => ({ txt: p.innerText.trim(), align: getComputedStyle(p).textAlign, right: Math.round(p.getBoundingClientRect().right) }));
  });
  out.f6_drawer = align;
  console.log('f6-drawer', JSON.stringify(align));
  await page.keyboard.press('Escape');
  await ctx.close();

  // 3) super-admin audit page
  const sctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar' });
  await sctx.addCookies([await cookie(superEmail)]);
  const sp = await sctx.newPage();
  await sp.goto(`${BASE}/super-admin/audit`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await sp.waitForTimeout(2500);
  const axeS = await sha(sp);
  const region = await sp.evaluate(() => {
    const r = document.querySelector('[role="region"][tabindex]');
    return r ? { tabindex: r.getAttribute('tabindex'), overflow: getComputedStyle(r).overflowX } : null;
  });
  out.f7_audit = { region, violations: axeS.violations.map((v) => v.id) };
  console.log('f7-audit', JSON.stringify(out.f7_audit));
  await sctx.close();
} catch (e) {
  out.fatal = String(e).slice(0, 300);
  console.error('FATAL', e);
} finally {
  if (browser) await browser.close().catch(() => {});
  try { await cleanup(); out.cleaned = true; } catch (e) { out.cleaned = String(e).slice(0, 150); }
  fs.writeFileSync('ux-fixes6.json', JSON.stringify(out, null, 1));
  console.log('cleaned', out.cleaned);
}
