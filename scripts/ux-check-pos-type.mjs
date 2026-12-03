// Verify: is the order-type control present at desktop width on /dashboard/pos ?
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'https://dokanstore.xyz';
const envVar = (n) => {
  const raw = fs.readFileSync(path.resolve('.env.local'), 'utf-8');
  return raw.match(new RegExp(`^${n}\\s*=\\s*(.+)$`, 'm'))[1].trim().replace(/^["']|["']$/g, '');
};
const SUPA = envVar('NEXT_PUBLIC_SUPABASE_URL');
const admin = createClient(SUPA, envVar('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const email = `ux-chk-${Date.now()}@dokan.test`;
const PW = 'E2e-test-123!';
let browser;
const out = { email };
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
  await admin.rpc('provision_auth_user', { p_email: email, p_password: PW, p_full_name: 'UX Chk', p_email_confirm: true });
  const pub = createClient(SUPA, envVar('NEXT_PUBLIC_SUPABASE_ANON_KEY'), { auth: { persistSession: false } });
  const { data: s } = await pub.auth.signInWithPassword({ email, password: PW });
  const ref = new URL(SUPA).hostname.split('.')[0];
  browser = await chromium.launch({ executablePath: '/usr/sbin/google-chrome-stable' });
  for (const [label, vp] of [['desktop-1440', { width: 1440, height: 900 }], ['tablet-1024', { width: 1024, height: 768 }], ['tablet-820', { width: 820, height: 1180 }], ['phone-390', { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport: vp, locale: 'ar' });
    await ctx.addCookies([{ name: `sb-${ref}-auth-token`, value: JSON.stringify(s.session), domain: 'dokanstore.xyz', path: '/' }]);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/onboarding`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);
    if (page.url().includes('onboarding')) {
      await page.getByRole('button', { name: 'التالي' }).first().click(); await page.waitForTimeout(500);
      await page.getByRole('button', { name: 'التالي' }).first().click(); await page.waitForTimeout(500);
      await page.getByRole('button', { name: /أنشئ متجرك/ }).first().click();
      await page.waitForURL(/dashboard/, { timeout: 30000 }).catch(() => {});
    }
    await page.goto(`${BASE}/dashboard/pos`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1800);
    out[label] = await page.evaluate(() => {
      const groups = [...document.querySelectorAll('[aria-label="نوع الطلب"], [role="group"]')].map((g) => ({
        aria: g.getAttribute('aria-label'), display: getComputedStyle(g).display, visible: g.getBoundingClientRect().height > 0,
        text: g.innerText.replace(/\s+/g, ' ').slice(0, 40), parentDisplay: getComputedStyle(g.parentElement).display,
      }));
      const bodyHasTable = document.body.innerText.includes('طاولة');
      const visibleButtons = [...document.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().height > 0).map((b) => (b.innerText || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
      return { groups, bodyHasTable, visibleButtons: visibleButtons.slice(0, 24) };
    });
    await page.screenshot({ path: `/home/ammar/.hermes/cache/scratch/ux/chk-pos-${label}.png` });
    console.log(label, JSON.stringify(out[label].groups), 'bodyHasTable=', out[label].bodyHasTable);
    await ctx.close();
  }
} catch (e) { out.fatal = String(e).slice(0, 300); console.error('FATAL', e); }
finally {
  if (browser) await browser.close().catch(() => {});
  try { await cleanup(email); out.cleaned = true; } catch (e) { out.cleaned = String(e).slice(0, 200); }
  fs.writeFileSync('ux-check-pos.json', JSON.stringify(out, null, 1));
  console.log('cleaned', out.cleaned);
}
