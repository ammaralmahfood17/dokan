// Full-coverage UX sweep: customer journey, every merchant modal, super-admin, edge routes.
// Creates a throwaway store + super-admin user, then deletes both.
import { chromium, devices } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.VERIFY_BASE || 'https://dokanstore.xyz';
const HOST = new URL(BASE).hostname;
const OUT = '/home/ammar/.hermes/cache/scratch/ux';
fs.mkdirSync(OUT, { recursive: true });
const envVar = (n) => {
  const raw = fs.readFileSync(path.resolve('.env.local'), 'utf-8');
  return raw.match(new RegExp(`^${n}\\s*=\\s*(.+)$`, 'm'))[1].trim().replace(/^["']|["']$/g, '');
};
const SUPA = envVar('NEXT_PUBLIC_SUPABASE_URL');
const admin = createClient(SUPA, envVar('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const PW = 'E2e-test-123!';
const stamp = Date.now();
const email = `ux-full-${stamp}@dokan.test`;
const superEmail = `ux-super-${stamp}@dokan.test`;
const slug = `ux-full-${stamp % 1e7}`;
const report = { base: BASE, screens: {}, flow: {} };

const note = (k, v) => { report.screens[k] = v; console.log(k, JSON.stringify(v)); };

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
      for (const t of ['service_requests', 'order_audit_logs', 'daily_order_counters', 'order_sequences', 'orders', 'push_subscriptions', 'subscription_payments', 'tables', 'products', 'categories', 'staff_members', 'telegram_links']) {
        await admin.from(t).delete().eq('project_id', pid);
      }
      await admin.from('projects').delete().eq('id', pid);
    }
    await admin.auth.admin.deleteUser(uid);
  }
}

async function sessionCookie(em) {
  const pub = createClient(SUPA, envVar('NEXT_PUBLIC_SUPABASE_ANON_KEY'), { auth: { persistSession: false } });
  const { data, error } = await pub.auth.signInWithPassword({ email: em, password: PW });
  if (error) throw new Error(em + ': ' + error.message);
  const ref = new URL(SUPA).hostname.split('.')[0];
  return { name: `sb-${ref}-auth-token`, value: JSON.stringify(data.session), domain: HOST, path: '/' };
}

const audit = async (page, key, opts = {}) => {
  await page.waitForTimeout(opts.wait ?? 1200);
  await page.screenshot({ path: path.join(OUT, `${key}.png`), fullPage: !!opts.full });
  let violations = [];
  try {
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
    violations = axe.violations.map((v) => `${v.id}:${v.impact}:${v.nodes.length}`);
  } catch (e) { violations = ['AXE_ERROR']; }
  const m = await page.evaluate(() => ({
    url: location.pathname,
    h1: [...document.querySelectorAll('h1')].map((h) => h.innerText.trim().slice(0, 40)),
    smallTargets: [...document.querySelectorAll('a,button,[role=button],input,select,summary')]
      .map((el) => { const r = el.getBoundingClientRect(); return { t: (el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 26), w: Math.round(r.width), h: Math.round(r.height) }; })
      .filter((x) => x.w > 0 && x.h > 0 && (x.w < 44 || x.h < 44)).slice(0, 6),
    overflowX: document.documentElement.scrollWidth > innerWidth + 1,
    overflowEls: [...document.querySelectorAll('body *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 2 || r.left < -2); }).length,
    text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 160),
  }));
  note(key, { ...m, violations });
  return m;
};

let browser;
try {
  // ---------- setup: merchant + store + 2 tables + super admin ----------
  const { data: uid } = await admin.rpc('provision_auth_user', { p_email: email, p_password: PW, p_full_name: 'UX Full', p_email_confirm: true });
  await admin.rpc('provision_auth_user', { p_email: superEmail, p_password: PW, p_full_name: 'UX Super', p_email_confirm: true });
  const { data: users } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const superId = users?.users.find((u) => u.email === superEmail)?.id;
  await admin.from('super_admins').insert({ user_id: superId });
  report.flow.merchantId = String(uid);

  browser = await chromium.launch({ executablePath: '/usr/sbin/google-chrome-stable' });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar' });
  await ctx.addCookies([await sessionCookie(email)]);
  const page = await ctx.newPage();

  // onboarding with the coffee template → products exist
  await page.goto(`${BASE}/onboarding`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await page.fill('#name', 'مقهى الفحص');
  await page.waitForTimeout(200);
  const slugInput = page.locator('#slug, #slug-step2').first();
  await page.getByRole('button', { name: 'التالي' }).first().click(); await page.waitForTimeout(500);
  if (await slugInput.count()) { await slugInput.fill(slug).catch(() => {}); }
  await page.getByRole('button', { name: 'التالي' }).first().click(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: /^مقهى/ }).first().click().catch(() => {});
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /أنشئ متجرك/ }).first().click();
  await page.waitForURL(/dashboard/, { timeout: 40000 });
  await page.waitForTimeout(1500);
  const { data: proj } = await admin.from('projects').select('id, slug').eq('name', 'مقهى الفحص').limit(1);
  const project = proj?.[0];
  report.flow.project = project;
  if (!project) throw new Error('project not created');
  for (const n of [1, 2]) {
    await admin.from('tables').insert({ project_id: project.id, number: n, slug: `t${n}`, qrcode: '', is_active: true });
  }
  const { data: tl } = await admin.from('tables').select('slug, number').eq('project_id', project.id).order('number');

  // ---------- A. customer journey (public menu) at 390px ----------
  const phone = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar-BH' });
  const cp = await phone.newPage();
  await cp.goto(`${BASE}/${project.slug}/menu/${tl?.[0]?.slug ?? 't1'}`, { waitUntil: 'networkidle' });
  await audit(cp, 'c1-menu');
  const addBtn = cp.locator('button[aria-label^="إضافة"]').first();
  if (await addBtn.count()) { await addBtn.click(); await cp.waitForTimeout(900); }
  await audit(cp, 'c2-menu-after-add');
  const cartBtn = cp.locator('[data-cart-bar], button:has-text("السلة"), a:has-text("السلة")').first();
  if (await cartBtn.count()) { await cartBtn.click().catch(() => {}); await cp.waitForTimeout(900); await audit(cp, 'c3-cart-sheet'); }
  // place the order if the confirm button is there
  const confirmOrder = cp.getByRole('button', { name: /تأكيد|إرسال الطلب/ }).first();
  if (await confirmOrder.count()) {
    await confirmOrder.click().catch(() => {});
    await cp.waitForTimeout(2500);
    await audit(cp, 'c4-order-confirm');
  }
  // storefront landing
  await cp.goto(`${BASE}/${project.slug}`, { waitUntil: 'networkidle' });
  await audit(cp, 'c5-storefront');
  await phone.close();

  // ---------- B. merchant screens + modals ----------
  await page.goto(`${BASE}/dashboard/orders`, { waitUntil: 'networkidle' }); await audit(page, 'm-orders-filled', { wait: 2000 });
  // order detail sheet
  const orderCard = page.locator('li button, li a').filter({ hasText: /order-|BHD/ }).first();
  if (await orderCard.count()) { await orderCard.click().catch(() => {}); await audit(page, 'm-order-detail-sheet', { wait: 1200 }); await page.keyboard.press('Escape').catch(() => {}); }

  await page.goto(`${BASE}/dashboard/kitchen`, { waitUntil: 'networkidle' }); await audit(page, 'm-kitchen-filled', { wait: 2000 });

  await page.goto(`${BASE}/dashboard/products`, { waitUntil: 'networkidle' }); await audit(page, 'm-products-filled', { wait: 2000 });
  const newProduct = page.getByRole('button', { name: /منتج جديد/ }).first();
  if (await newProduct.count()) { await newProduct.click().catch(() => {}); await audit(page, 'm-product-form-modal', { wait: 1200 }); await page.keyboard.press('Escape').catch(() => {}); }

  await page.goto(`${BASE}/dashboard/tables`, { waitUntil: 'networkidle' }); await audit(page, 'm-tables-filled', { wait: 2000 });
  const qrBtn = page.getByRole('button', { name: /QR|رمز/ }).first();
  if (await qrBtn.count()) { await qrBtn.click().catch(() => {}); await audit(page, 'm-table-qr-modal', { wait: 1200 }); await page.keyboard.press('Escape').catch(() => {}); }

  await page.goto(`${BASE}/dashboard/pos`, { waitUntil: 'networkidle' }); await audit(page, 'm-pos-filled', { wait: 2000 });
  const posCard = page.locator('[data-pos-card]').first();
  if (await posCard.count()) { await posCard.click().catch(() => {}); await audit(page, 'm-pos-addon-or-cart', { wait: 1200 }); }
  const cartOpen = page.getByRole('button', { name: 'عرض السلة' });
  if (await cartOpen.count().catch(() => 0)) { await cartOpen.click().catch(() => {}); await page.waitForTimeout(700); }
  const confirmBtn = page.getByRole('button', { name: 'تأكيد الطلب', exact: true });
  if (await confirmBtn.count().catch(() => 0)) {
    await confirmBtn.click({ force: true }).catch(() => {});
    await audit(page, 'm-pos-payment-sheet', { wait: 1200 });
  }

  // ---------- C. edge routes ----------
  for (const [k, u] of [['e-update-password', '/update-password'], ['e-subscription-expired', '/subscription-expired'], ['e-store-unavailable', '/store-unavailable'], ['e-404', '/this-page-does-not-exist']]) {
    await page.goto(BASE + u, { waitUntil: 'networkidle' }).catch(() => {});
    await audit(page, k);
  }

  // ---------- D. super-admin ----------
  const sctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar' });
  await sctx.addCookies([await sessionCookie(superEmail)]);
  const sp = await sctx.newPage();
  for (const [k, u] of [['s-users', '/super-admin'], ['s-analytics', '/super-admin/analytics'], ['s-subscriptions', '/super-admin/subscriptions'], ['s-audit', '/super-admin/audit']]) {
    await sp.goto(BASE + u, { waitUntil: 'networkidle' }).catch(() => {});
    await audit(sp, k, { wait: 2000 });
  }
  await sctx.close();
} catch (e) {
  report.fatal = String(e).slice(0, 400);
  console.error('FATAL', e);
} finally {
  if (browser) await browser.close().catch(() => {});
  try { await cleanup(); report.cleaned = true; } catch (e) { report.cleaned = String(e).slice(0, 200); }
  fs.writeFileSync('ux-full-coverage.json', JSON.stringify(report, null, 1));
  console.log('cleaned', report.cleaned);
}
