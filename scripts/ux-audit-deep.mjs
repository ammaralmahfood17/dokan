// Final coverage: order detail, table session, import menu, inventory modal,
// impersonation banner, offline state, notification consent.
import { chromium, devices } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.VERIFY_BASE || 'https://dokanstore.xyz';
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
const email = `ux-deep-${stamp}@dokan.test`;
const superEmail = `ux-sa-${stamp}@dokan.test`;
const report = {};
let browser;

const audit = async (page, key, wait = 1200) => {
  await page.waitForTimeout(wait);
  await page.screenshot({ path: path.join(OUT, `${key}.png`) });
  let violations = [];
  try {
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
    violations = axe.violations.map((v) => `${v.id}:${v.impact}:${v.nodes.length}`);
  } catch { violations = ['AXE_ERROR']; }
  const m = await page.evaluate(() => ({
    url: location.pathname,
    dialogs: [...document.querySelectorAll('[role="dialog"]')].map((d) => d.getAttribute('aria-label')).slice(0, 3),
    h1: [...document.querySelectorAll('h1')].map((h) => h.innerText.trim().slice(0, 40)),
    smallTargets: [...document.querySelectorAll('a,button,[role=button],input,select,summary')]
      .map((el) => { const r = el.getBoundingClientRect(); return { t: (el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 28), w: Math.round(r.width), h: Math.round(r.height) }; })
      .filter((x) => x.w > 0 && x.h > 0 && (x.w < 44 || x.h < 44)).slice(0, 8),
    overflowX: document.documentElement.scrollWidth > innerWidth + 1,
    text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 120),
  }));
  report[key] = { ...m, violations };
  console.log(key, JSON.stringify(report[key]));
};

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

try {
  await admin.rpc('provision_auth_user', { p_email: email, p_password: PW, p_full_name: 'UX Deep', p_email_confirm: true });
  await admin.rpc('provision_auth_user', { p_email: superEmail, p_password: PW, p_full_name: 'UX SA', p_email_confirm: true });
  const { data: allUsers } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const superId = allUsers?.users.find((u) => u.email === superEmail)?.id;
  await admin.from('super_admins').insert({ user_id: superId });

  browser = await chromium.launch({ executablePath: '/usr/sbin/google-chrome-stable' });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar' });
  const pub = createClient(SUPA, envVar('NEXT_PUBLIC_SUPABASE_ANON_KEY'), { auth: { persistSession: false } });
  const { data: s } = await pub.auth.signInWithPassword({ email, password: PW });
  const ref = new URL(SUPA).hostname.split('.')[0];
  await ctx.addCookies([{ name: `sb-${ref}-auth-token`, value: JSON.stringify(s.session), domain: HOST, path: '/' }]);
  const page = await ctx.newPage();

  // onboarding + products
  await page.goto(`${BASE}/onboarding`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await page.fill('#name', 'مقهى الفحص العميق');
  await page.getByRole('button', { name: 'التالي' }).first().click(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'التالي' }).first().click(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: /^مقهى/ }).first().click().catch(() => {});
  await page.getByRole('button', { name: /أنشئ متجرك/ }).first().click();
  await page.waitForURL(/dashboard/, { timeout: 40000 });
  await page.waitForTimeout(1500);
  const { data: proj } = await admin.from('projects').select('id, slug').eq('name', 'مقهى الفحص العميق').limit(1);
  const project = proj?.[0];
  if (!project) throw new Error('no project');
  const { data: tables } = await admin.from('tables').insert([
    { project_id: project.id, number: 1, slug: 't1', qrcode: '', is_active: true },
    { project_id: project.id, number: 2, slug: 't2', qrcode: '', is_active: true },
  ]).select('id, number, slug');

  // seed one order so the boards are not empty
  const { data: order, error: orderErr } = await admin.from('orders').insert({
    project_id: project.id, order_number: 101, status: 'pending', total_amount: 2.7, type: 'dinein',
    table_id: tables?.[0]?.id ?? null, notes: 'بدون سكر', payment_method: 'cash', paid_at: new Date().toISOString(),
  }).select('id').single();
  if (orderErr) console.error('order insert:', orderErr.message);
  if (order) await admin.from('order_items').insert({ order_id: order.id, product_name: 'إسبريسو', quantity: 2, unit_price: 0.9, addons: [] });

  // 1) order detail sheet
  await page.goto(`${BASE}/dashboard/orders`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  const detail = page.locator('button[aria-label^="تفاصيل الطلب"]').first();
  if (await detail.count()) { await detail.click(); await audit(page, 'd1-order-detail'); await page.keyboard.press('Escape').catch(() => {}); }
  else { await audit(page, 'd1-order-detail'); report['d1-order-detail'].note = 'detail button not found'; }

  // 2) table session drawer — list view, click the table row
  await page.goto(`${BASE}/dashboard/tables`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /قائمة|عرض كقائمة/ }).first().click().catch(() => {});
  await page.waitForTimeout(900);
  const rowBtn = page.locator('button, a').filter({ hasText: /طاولة 0?1|01/ }).first();
  if (await rowBtn.count()) { await rowBtn.click().catch(() => {}); await audit(page, 'd2-table-session-drawer'); await page.keyboard.press('Escape').catch(() => {}); }
  else { await audit(page, 'd2-table-session-drawer'); report['d2-table-session-drawer'].note = 'row not found'; }

  // 3) import menu modal
  await page.goto(`${BASE}/dashboard/products`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const imp = page.getByRole('button', { name: /استيراد منيو/ }).first();
  if (await imp.count()) { await imp.click(); await audit(page, 'd3-import-menu'); await page.keyboard.press('Escape').catch(() => {}); }
  else { await audit(page, 'd3-import-menu'); report['d3-import-menu'].note = 'button not found'; }

  // 4) inventory ingredient modal
  await page.goto(`${BASE}/dashboard/inventory`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const ing = page.getByRole('button', { name: /مكوّن جديد/ }).first();
  if (await ing.count()) { await ing.click(); await audit(page, 'd4-inventory-modal'); await page.keyboard.press('Escape').catch(() => {}); }
  else { await audit(page, 'd4-inventory-modal'); report['d4-inventory-modal'].note = 'button not found'; }

  // 5) offline state on the customer menu
  const off = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar-BH' });
  const op = await off.newPage();
  await op.goto(`${BASE}/${project.slug}/menu/t1`, { waitUntil: 'networkidle' }).catch(() => {});
  await op.waitForTimeout(1000);
  await off.setOffline(true);
  await op.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  await audit(op, 'd5-offline-menu', 2500).catch(async () => { await audit(op, 'd5-offline-menu', 500); });
  await off.setOffline(false);
  await off.close();

  // 6) notification consent (settings → تفعيل)
  await page.goto(`${BASE}/dashboard/settings`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const enable = page.getByRole('button', { name: /^تفعيل$/ }).first();
  if (await enable.count()) { await enable.click().catch(() => {}); await audit(page, 'd6-notification-consent', 1500); }
  else { await audit(page, 'd6-notification-consent'); report['d6-notification-consent'].note = 'no enable button'; }

  // 7) impersonation: super admin opens the merchant's dashboard
  const sctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar' });
  await sctx.addCookies([await (async () => {
    const p2 = createClient(SUPA, envVar('NEXT_PUBLIC_SUPABASE_ANON_KEY'), { auth: { persistSession: false } });
    const r = await p2.auth.signInWithPassword({ email: superEmail, password: PW });
    return { name: `sb-${ref}-auth-token`, value: JSON.stringify(r.data.session), domain: HOST, path: '/' };
  })()]);
  const sp = await sctx.newPage();
  await sp.goto(`${BASE}/super-admin/subscriptions`, { waitUntil: 'networkidle' });
  await sp.waitForTimeout(2000);
  const card = sp.locator('div,li,tr').filter({ hasText: 'مقهى الفحص العميق' }).last();
  const impBtn = card.getByRole('button', { name: 'دخول كمالك' }).first();
  if (await impBtn.count()) {
    await impBtn.click();
    await sp.waitForTimeout(3500);
    await sp.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' }).catch(() => {});
    await audit(sp, 'd7-impersonation-banner', 2000);
  } else { report['d7-impersonation-banner'] = { note: 'impersonate button not found' }; console.log('d7: not found'); }
  await sctx.close();
} catch (e) {
  report.fatal = String(e).slice(0, 400);
  console.error('FATAL', e);
} finally {
  if (browser) await browser.close().catch(() => {});
  try { await cleanup(); report.cleaned = true; } catch (e) { report.cleaned = String(e).slice(0, 200); }
  fs.writeFileSync('ux-deep-coverage.json', JSON.stringify(report, null, 1));
  console.log('cleaned', report.cleaned);
}
