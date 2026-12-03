// Authenticated UX sweep: real merchant account against production, cleaned up after.
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'https://dokanstore.xyz';
const OUT = '/home/ammar/.hermes/cache/scratch/ux';
fs.mkdirSync(OUT, { recursive: true });

function envVar(name) {
  const raw = fs.readFileSync(path.resolve('.env.local'), 'utf-8');
  const m = raw.match(new RegExp(`^${name}\\s*=\\s*(.+)$`, 'm'));
  if (!m) throw new Error(`Missing ${name}`);
  return m[1].trim().replace(/^["']|["']$/g, '');
}
const SUPA = envVar('NEXT_PUBLIC_SUPABASE_URL');
const SERVICE = envVar('SUPABASE_SERVICE_ROLE_KEY');
const ANON = envVar('NEXT_PUBLIC_SUPABASE_ANON_KEY');
const admin = createClient(SUPA, SERVICE, { auth: { autoRefreshToken: false, persistSession: false } });
const PASSWORD = 'E2e-test-123!';
const email = `ux-audit-${Date.now()}@dokan.test`;

async function resolveUserId(email) {
  const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  return data?.users.find((u) => u.email === email)?.id ?? null;
}
async function cleanup(email) {
  const userId = await resolveUserId(email);
  let projectId = null;
  if (userId) {
    const { data } = await admin.from('staff_members').select('project_id').eq('user_id', userId);
    projectId = data?.[0]?.project_id ?? null;
  }
  if (projectId) {
    const { data: orders } = await admin.from('orders').select('id').eq('project_id', projectId);
    for (const o of orders ?? []) await admin.from('order_items').delete().eq('order_id', o.id);
    for (const t of ['service_requests', 'order_audit_logs', 'daily_order_counters', 'order_sequences', 'orders', 'push_subscriptions', 'subscription_payments', 'tables', 'products', 'categories', 'staff_members', 'telegram_links']) {
      await admin.from(t).delete().eq('project_id', projectId);
    }
    await admin.from('projects').delete().eq('id', projectId);
  }
  await admin.from('super_admins').delete().eq('user_id', userId ?? '');
  if (userId) await admin.auth.admin.deleteUser(userId);
}

const report = { email, screens: {}, flow: {} };
let browser;
try {
  const { data: uid, error: provErr } = await admin.rpc('provision_auth_user', {
    p_email: email, p_password: PASSWORD, p_full_name: 'UX Audit', p_email_confirm: true,
  });
  if (provErr) throw new Error('provision: ' + provErr.message);
  report.userId = String(uid);

  const pub = createClient(SUPA, ANON, { auth: { persistSession: false } });
  const { data: signIn, error: siErr } = await pub.auth.signInWithPassword({ email, password: PASSWORD });
  if (siErr) throw new Error('signin: ' + siErr.message);
  const ref = new URL(SUPA).hostname.split('.')[0];

  browser = await chromium.launch({ executablePath: '/usr/sbin/google-chrome-stable' });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar' });
  await ctx.addCookies([{ name: `sb-${ref}-auth-token`, value: JSON.stringify(signIn.session), domain: 'dokanstore.xyz', path: '/' }]);

  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 180)); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + String(e).slice(0, 180)));

  const snap = async (key, opts = {}) => {
    await page.waitForTimeout(opts.wait ?? 1200);
    const file = path.join(OUT, `${key}.png`);
    await page.screenshot({ path: file, fullPage: opts.full ?? false });
    let axe = { violations: [] };
    try {
      axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
    } catch {}
    const m = await page.evaluate(() => {
      const vw = innerWidth;
      const overflow = [...document.querySelectorAll('body *')].filter((el) => {
        const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > vw + 2 || r.left < -2);
      }).slice(0, 6).map((el) => ({ tag: el.tagName, cls: String(el.className || '').slice(0, 50) }));
      const small = [...document.querySelectorAll('a,button,[role=button],input,select,summary')]
        .map((el) => { const r = el.getBoundingClientRect(); return { t: (el.innerText || el.getAttribute('aria-label') || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 34), w: Math.round(r.width), h: Math.round(r.height) }; })
        .filter((x) => x.w > 0 && x.h > 0 && (x.w < 44 || x.h < 44));
      const labels = [...document.querySelectorAll('input')].map((i) => ({ id: i.id, has: !!(i.labels && i.labels.length) || !!i.getAttribute('aria-label'), ac: i.getAttribute('autocomplete'), type: i.type }));
      return {
        url: location.pathname, title: document.title,
        h1: [...document.querySelectorAll('h1')].map((h) => h.innerText.trim()),
        buttons: [...document.querySelectorAll('button,a.btn,[role=button]')].map((b) => (b.innerText || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 30)).filter(Boolean).slice(0, 14),
        navItems: [...document.querySelectorAll('nav a,nav button')].map((n) => (n.innerText || n.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 24)).filter(Boolean),
        overflow, smallCount: small.length, small: small.slice(0, 8),
        unlabelledInputs: labels.filter((l) => !l.has).length, inputsNoAutocomplete: labels.filter((l) => !l.ac && ['email', 'password', 'tel'].includes(l.type)).length,
        scrollH: document.body.scrollHeight, emptyState: document.body.innerText.includes('لا يوجد') || document.body.innerText.includes('لا توجد'),
      };
    });
    report.screens[key] = {
      ...m,
      violations: axe.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, help: v.help, sample: v.nodes[0]?.html.slice(0, 160), target: v.nodes[0]?.target?.join(' ') })),
      consoleErrors: [...new Set(errors)].slice(0, 5),
    };
    errors.length = 0;
    console.log(`[${key}] viol=${axe.violations.length} small=${m.smallCount} h1=${m.h1.join('|')}`);
    return m;
  };

  // ---- onboarding (fresh account) ----
  let t0 = Date.now();
  await page.goto(`${BASE}/onboarding`, { waitUntil: 'networkidle' });
  await snap('01-onboarding-step1');
  await page.fill('#name', 'مقهى التجربة');
  await page.waitForTimeout(300);
  const slugShown = await page.inputValue('#name');
  await page.getByRole('button', { name: /التالي|متابعة/ }).first().click();
  await page.waitForTimeout(700);
  await snap('02-onboarding-step2');
  await page.getByRole('button', { name: /التالي|متابعة/ }).first().click();
  await page.waitForTimeout(700);
  await snap('03-onboarding-step3');
  // pick first starter template if present
  const tplBtn = page.getByRole('button', { name: /مقهى|قهوة|شاي|عصير/ }).first();
  if (await tplBtn.count()) { await tplBtn.click().catch(() => {}); await page.waitForTimeout(400); }
  const submit = page.getByRole('button', { name: /أنشئ متجرك|إنشاء|ابدأ|فتح/ }).first();
  const submitLabel = (await submit.innerText().catch(() => '')).trim();
  await submit.click().catch(() => {});
  await page.waitForURL(/dashboard/, { timeout: 30000 }).catch(() => {});
  report.flow.onboardingMs = Date.now() - t0;
  report.flow.submitLabel = submitLabel;
  report.flow.slug = page.url().split('/')[3] ?? null;

  const dash = await snap('04-dashboard', { wait: 2500, full: true });
  report.flow.projectUrl = page.url();

  for (const [key, url, opts] of [
    ['05-pos', '/dashboard/pos', { wait: 2500 }],
    ['06-orders', '/dashboard/orders', { wait: 2000 }],
    ['07-products', '/dashboard/products', { wait: 2000 }],
    ['08-inventory', '/dashboard/inventory', { wait: 2000 }],
    ['09-kitchen', '/dashboard/kitchen', { wait: 2000 }],
    ['10-tables', '/dashboard/tables', { wait: 2000 }],
    ['11-analytics', '/dashboard/analytics', { wait: 2500, full: true }],
    ['12-settings', '/dashboard/settings', { wait: 2000, full: true }],
  ]) {
    await page.goto(BASE + url, { waitUntil: 'networkidle' }).catch(() => {});
    await snap(key, opts);
  }
} catch (e) {
  report.fatal = String(e).slice(0, 500);
  console.error('FATAL', e);
} finally {
  if (browser) await browser.close().catch(() => {});
  try { await cleanup(email); report.cleanedUp = true; } catch (e) { report.cleanedUp = String(e).slice(0, 200); }
  fs.writeFileSync('ux-audit-authed.json', JSON.stringify(report, null, 1));
  console.log('WROTE ux-audit-authed.json cleaned=', report.cleanedUp);
}
