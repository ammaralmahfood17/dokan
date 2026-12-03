// Targeted: table session drawer, empty-name button, dialog names, impersonation.
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import crypto from 'node:crypto';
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
const ANON = envVar('NEXT_PUBLIC_SUPABASE_ANON_KEY');
const PW = 'E2e-test-123!';
const stamp = Date.now();
const email = `ux-t-${stamp}@dokan.test`;
const superEmail = `ux-t-sa-${stamp}@dokan.test`;
const NAME = 'مقهى الفحص الدقيق';
const report = {};
let browser;

async function cookie(em) {
  const p = createClient(SUPA, ANON, { auth: { persistSession: false } });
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

const snap = async (page, key, wait = 1200) => {
  await page.waitForTimeout(wait);
  await page.screenshot({ path: path.join(OUT, `${key}.png`) });
  const m = await page.evaluate(() => {
    const dialogs = [...document.querySelectorAll('[role="dialog"]')].map((d) => ({
      aria: d.getAttribute('aria-label'),
      labelledby: d.getAttribute('aria-labelledby') ? document.getElementById(d.getAttribute('aria-labelledby'))?.innerText?.slice(0, 40) : null,
      heading: d.querySelector('h2,h3')?.innerText?.slice(0, 40),
    }));
    const nameless = [...document.querySelectorAll('button,a[role=button]')]
      .filter((b) => {
        const r = b.getBoundingClientRect();
        const txt = (b.innerText || '').trim();
        return r.height > 0 && !txt && !b.getAttribute('aria-label') && !b.getAttribute('aria-labelledby') && !b.getAttribute('title');
      })
      .slice(0, 5)
      .map((b) => ({ html: b.outerHTML.slice(0, 200), w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height) }));
    return { url: location.pathname, dialogs, nameless, text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 100) };
  });
  report[key] = m;
  console.log(key, JSON.stringify(m));
};

try {
  await admin.rpc('provision_auth_user', { p_email: email, p_password: PW, p_full_name: 'UX T', p_email_confirm: true });
  await admin.rpc('provision_auth_user', { p_email: superEmail, p_password: PW, p_full_name: 'UX T SA', p_email_confirm: true });
  const { data: users } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  await admin.from('super_admins').insert({ user_id: users.users.find((u) => u.email === superEmail).id });

  browser = await chromium.launch({ executablePath: '/usr/sbin/google-chrome-stable' });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar' });
  await ctx.addCookies([await cookie(email)]);
  const page = await ctx.newPage();

  await page.goto(`${BASE}/onboarding`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await page.fill('#name', NAME);
  await page.getByRole('button', { name: 'التالي' }).first().click(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'التالي' }).first().click(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: /^مقهى/ }).first().click().catch(() => {});
  await page.getByRole('button', { name: /أنشئ متجرك/ }).first().click();
  await page.waitForURL(/dashboard/, { timeout: 40000 });
  await page.waitForTimeout(1200);
  const urow = await admin.from('staff_members').select('project_id').eq('user_id', (await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })).data.users.find((u) => u.email === email).id);
  const { data: proj } = await admin.from('projects').select('id, slug, name').eq('id', urow.data[0].project_id).limit(1);
  const project = proj[0];
  console.error('project:', project?.name, project?.slug);
  const { data: tables, error: tErr } = await admin.from('tables').insert([
    { project_id: project.id, number: 1, slug: 't1', qrcode: crypto.randomUUID(), is_active: true },
    { project_id: project.id, number: 2, slug: 't2', qrcode: crypto.randomUUID(), is_active: true },
  ]).select('id,number');
  if (tErr) console.error('tables:', tErr.message);
  if (!tables?.length) throw new Error('no tables');
  const { data: order, error: oErr } = await admin.from('orders').insert({
    project_id: project.id, order_number: 101, status: 'pending', total_amount: 2.7, type: 'dinein',
    table_id: tables[0].id, payment_method: 'cash', paid_at: new Date().toISOString(),
  }).select('id').single();
  if (oErr) console.error('order:', oErr.message);
  if (order) await admin.from('order_items').insert({ order_id: order.id, product_name: 'إسبريسو', quantity: 2, unit_price: 0.9, addons: [] });

  // dialog names on the order detail sheet
  await page.goto(`${BASE}/dashboard/orders`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2200);
  const detail = page.locator('button[aria-label^="تفاصيل الطلب"]').first();
  if (await detail.count()) { await detail.click(); await snap(page, 't1-order-detail'); await page.keyboard.press('Escape'); }
  else console.log('t1: no detail button');

  // table session drawer via list view
  await page.goto(`${BASE}/dashboard/tables`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1800);
  await page.getByRole('button', { name: 'الطاولات و QR' }).first().click().catch(() => {});
  await page.waitForTimeout(900);
  const sessionBtn = page.getByRole('button', { name: 'الجلسة' }).first();
  if (await sessionBtn.count()) { await sessionBtn.click(); await snap(page, 't2-table-session'); await page.keyboard.press('Escape'); }
  else console.log('t2: no session button');

  // settings: click تفعيل, catch the nameless button
  await page.goto(`${BASE}/dashboard/settings`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const en = page.getByRole('button', { name: 'تفعيل' }).first();
  if (await en.count()) { await en.click(); await snap(page, 't3-notification-loading', 1500); }
  {
    const { AxeBuilder } = await import('@axe-core/playwright');
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    report['t3-axe'] = axe.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.html.slice(0, 180)) }));
    console.log('t3-axe', JSON.stringify(report['t3-axe']));
  }

  // impersonation
  const sctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar' });
  await sctx.addCookies([await cookie(superEmail)]);
  const sp = await sctx.newPage();
  await sp.goto(`${BASE}/super-admin/subscriptions`, { waitUntil: 'networkidle' });
  await sp.waitForTimeout(2500);
  const row = sp.locator('div,li,tr').filter({ hasText: NAME }).filter({ has: sp.getByRole('button', { name: 'دخول كمالك' }) }).last();
  const btn = row.getByRole('button', { name: 'دخول كمالك' }).first();
  if (await btn.count()) {
    await btn.click();
    await sp.waitForTimeout(4000);
    await sp.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' }).catch(() => {});
    await snap(sp, 't4-impersonation-banner', 2000);
  } else console.log('t4: impersonate button not found in row');
  await sctx.close();
} catch (e) {
  report.fatal = String(e).slice(0, 300);
  console.error('FATAL', e);
} finally {
  if (browser) await browser.close().catch(() => {});
  try { await cleanup(); report.cleaned = true; } catch (e) { report.cleaned = String(e).slice(0, 150); }
  fs.writeFileSync('ux-targeted.json', JSON.stringify(report, null, 1));
  console.log('cleaned', report.cleaned);
}
