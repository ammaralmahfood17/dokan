// Inventory of sub-44px interactive targets across every merchant screen.
import { chromium } from 'playwright';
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
const PW = 'E2e-test-123!';
const email = `ux-targets-${Date.now()}@dokan.test`;
const out = {};
let browser;

async function cleanup(em) {
  const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const uid = data?.users.find((u) => u.email === em)?.id ?? null;
  if (!uid) return;
  const r = await admin.from('staff_members').select('project_id').eq('user_id', uid);
  for (const row of r.data ?? []) {
    for (const t of ['orders', 'tables', 'products', 'categories', 'staff_members']) await admin.from(t).delete().eq('project_id', row.project_id);
    await admin.from('projects').delete().eq('id', row.project_id);
  }
  await admin.auth.admin.deleteUser(uid);
}

try {
  await admin.rpc('provision_auth_user', { p_email: email, p_password: PW, p_full_name: 'UX T', p_email_confirm: true });
  const pub = createClient(SUPA, envVar('NEXT_PUBLIC_SUPABASE_ANON_KEY'), { auth: { persistSession: false } });
  const { data: s } = await pub.auth.signInWithPassword({ email, password: PW });
  const ref = new URL(SUPA).hostname.split('.')[0];
  browser = await chromium.launch({ executablePath: '/usr/sbin/google-chrome-stable' });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar' });
  await ctx.addCookies([{ name: `sb-${ref}-auth-token`, value: JSON.stringify(s.session), domain: HOST, path: '/' }]);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/onboarding`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(1500);
  await page.fill('#name', 'مقهى القياس');
  await page.getByRole('button', { name: 'التالي' }).first().click(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'التالي' }).first().click(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: /^مقهى/ }).first().click().catch(() => {});
  await page.getByRole('button', { name: /أنشئ متجرك/ }).first().click();
  await page.waitForURL(/dashboard/, { timeout: 60000 });
  const uid = (await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })).data.users.find((u) => u.email === email).id;
  const pid = (await admin.from('staff_members').select('project_id').eq('user_id', uid)).data[0].project_id;
  await admin.from('tables').insert({ project_id: pid, number: 1, slug: 't1', qrcode: crypto.randomUUID(), is_active: true });

  for (const [k, u] of [['dashboard', '/dashboard'], ['pos', '/dashboard/pos'], ['orders', '/dashboard/orders'], ['products', '/dashboard/products'], ['inventory', '/dashboard/inventory'], ['kitchen', '/dashboard/kitchen'], ['tables', '/dashboard/tables'], ['analytics', '/dashboard/analytics'], ['settings', '/dashboard/settings']]) {
    await page.goto(BASE + u, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForTimeout(2200);
    const small = await page.evaluate(() => [...document.querySelectorAll('a,button,[role=button],summary')]
      .map((el) => {
        const r = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        const before = getComputedStyle(el, '::before');
        const expanded = before.content !== 'none' && parseFloat(before.top) < 0;
        return { t: (el.innerText || el.getAttribute('aria-label') || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 26), w: Math.round(r.width), h: Math.round(r.height), vis: r.height > 0 && st.visibility !== 'hidden', expanded };
      })
      .filter((x) => x.vis && !x.expanded && (x.w < 44 || x.h < 44)));
    out[k] = small;
    console.log(k, small.length, JSON.stringify(small.slice(0, 9)));
  }
} catch (e) {
  out.fatal = String(e).slice(0, 300);
  console.error('FATAL', e);
} finally {
  if (browser) await browser.close().catch(() => {});
  try { await cleanup(email); out.cleaned = true; } catch (e) { out.cleaned = String(e).slice(0, 150); }
  fs.writeFileSync('ux-targets.json', JSON.stringify(out, null, 1));
  console.log('cleaned', out.cleaned);
}
