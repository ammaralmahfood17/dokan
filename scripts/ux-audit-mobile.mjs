// Mobile UX pass (390x844) on the authed dashboard, cleaned up after.
import { chromium, devices } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'https://dokanstore.xyz';
const OUT = '/home/ammar/.hermes/cache/scratch/ux';
fs.mkdirSync(OUT, { recursive: true });
const envVar = (n) => {
  const raw = fs.readFileSync(path.resolve('.env.local'), 'utf-8');
  const m = raw.match(new RegExp(`^${n}\\s*=\\s*(.+)$`, 'm'));
  return m[1].trim().replace(/^["']|["']$/g, '');
};
const SUPA = envVar('NEXT_PUBLIC_SUPABASE_URL');
const admin = createClient(SUPA, envVar('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const email = `ux-mob-${Date.now()}@dokan.test`;
const PW = 'E2e-test-123!';
const meta = { email, shots: [] };

async function cleanup(email) {
  const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const uid = data?.users.find((u) => u.email === email)?.id ?? null;
  let pid = null;
  if (uid) {
    const r = await admin.from('staff_members').select('project_id').eq('user_id', uid);
    pid = r.data?.[0]?.project_id ?? null;
  }
  if (pid) {
    const { data: orders } = await admin.from('orders').select('id').eq('project_id', pid);
    for (const o of orders ?? []) await admin.from('order_items').delete().eq('order_id', o.id);
    for (const t of ['service_requests', 'order_audit_logs', 'daily_order_counters', 'order_sequences', 'orders', 'push_subscriptions', 'subscription_payments', 'tables', 'products', 'categories', 'staff_members', 'telegram_links']) {
      await admin.from(t).delete().eq('project_id', pid);
    }
    await admin.from('projects').delete().eq('id', pid);
  }
  if (uid) await admin.auth.admin.deleteUser(uid);
}

let browser;
try {
  await admin.rpc('provision_auth_user', { p_email: email, p_password: PW, p_full_name: 'UX Mob', p_email_confirm: true });
  const pub = createClient(SUPA, envVar('NEXT_PUBLIC_SUPABASE_ANON_KEY'), { auth: { persistSession: false } });
  const { data: s } = await pub.auth.signInWithPassword({ email, password: PW });
  const ref = new URL(SUPA).hostname.split('.')[0];

  browser = await chromium.launch({ executablePath: '/usr/sbin/google-chrome-stable' });
  const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' });
  await ctx.addCookies([{ name: `sb-${ref}-auth-token`, value: JSON.stringify(s.session), domain: 'dokanstore.xyz', path: '/' }]);
  const page = await ctx.newPage();

  await page.goto(`${BASE}/onboarding`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/m-01-onboarding1.png` });
  await page.getByRole('button', { name: 'التالي' }).first().click();
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'التالي' }).first().click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/m-03-onboarding3.png` });
  await page.getByRole('button', { name: /أنشئ متجرك/ }).first().click();
  await page.waitForURL(/dashboard/, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2000);

  for (const [k, u] of [['m-04-dashboard', '/dashboard'], ['m-05-pos', '/dashboard/pos'], ['m-06-orders', '/dashboard/orders'], ['m-07-products', '/dashboard/products'], ['m-10-tables', '/dashboard/tables']]) {
    await page.goto(BASE + u, { waitUntil: 'networkidle' }).catch(() => {});
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `${OUT}/${k}.png` });
    const m = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth, vw: innerWidth,
      overflow: [...document.querySelectorAll('body *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 2 || r.left < -2); }).slice(0, 6).map((el) => ({ tag: el.tagName, cls: String(el.className || '').slice(0, 60) })),
      navVisible: !!document.querySelector('nav, aside'),
      bodyText: document.body.innerText.slice(0, 120).replace(/\s+/g, ' '),
    }));
    meta.shots.push({ k, ...m });
    console.log(k, 'vw', m.vw, 'scrollW', m.scrollW, 'overflow', m.overflow.length, '| nav:', m.navVisible);
  }
} catch (e) {
  meta.fatal = String(e).slice(0, 400);
  console.error('FATAL', e);
} finally {
  if (browser) await browser.close().catch(() => {});
  try { await cleanup(email); meta.cleaned = true; } catch (e) { meta.cleaned = String(e).slice(0, 200); }
  fs.writeFileSync('ux-audit-mobile.json', JSON.stringify(meta, null, 1));
  console.log('done cleaned=', meta.cleaned);
}
