import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {
  admin,
  cleanupTestUser,
  createTestUser,
  getAuthCookies,
  makeEmail,
  TEST_PASSWORD,
} from './helpers';

/**
 * The accessibility gate — 2026-10 audit, Wave 3 T10 (owner decision 6).
 *
 * axe is BLOCKING on these routes: zero `serious`/`critical` violations. The owner's four are
 * /login, /dashboard/pos, checkout and one public menu URL; /register is included because it is
 * the first screen a merchant sees and it costs nothing to guard.
 *
 * ⚠️ The suite defaults to http://localhost:3000 and refuses a remote database unless the run
 * opts in (E2E_ALLOW_PROD=1 / E2E_ALLOW_PROD_DB=1, see e2e/target.ts) — its seeding helpers write
 * REAL users, projects and orders. To audit production on purpose:
 *
 *   E2E_BASE_URL=https://dokanstore.xyz E2E_ALLOW_PROD=1 npm run a11y
 *
 * The authenticated routes need a signed-in staff member. When the seeding helpers are
 * available (a local stack, or production with TEST_PASSWORD set) the spec seeds its own store;
 * otherwise it SKIPS rather than reporting a false pass on a page it never reached — a redirect
 * to /login measured as "/dashboard/pos is clean" would be exactly the vacuous gate this
 * finding is about.
 */

// v2.0: the landing is the product's public face and the owner's highest-leverage
// surface, so it is part of the blocking set — not just the auth screens.
// Phase 2 (docs/appllama-design-bar-plan.md): the full public surface, not just the
// three entry points — every page a visitor can hit before signing in.
const PUBLIC_ROUTES = [
  '/',
  '/login',
  '/register',
  '/reset-password',
  '/update-password',
  '/privacy',
  '/terms',
  '/store-unavailable',
  '/subscription-expired',
];
// Owner decision 6 also names a public menu URL. Its path contains a store and table slug,
// which only the operator knows for a live deployment, so it is passed in:
//   E2E_MENU_PATH=/estikana/menu/table-1 npm run a11y
// Unset means SKIPPED, never silently "clean".
const MENU_PATH = process.env.E2E_MENU_PATH;
if (MENU_PATH) PUBLIC_ROUTES.push(MENU_PATH);

/**
 * Seeding is OPT-IN (A11Y_SEED=1) because it writes real rows on whatever E2E_BASE_URL points
 * at - production by default. Off, this file is a read-only check of the public routes; on, it
 * seeds its own throwaway store with the service-role client (the same pattern the other e2e
 * specs use), exercises the signed-in routes, and deletes everything it created in afterAll.
 */
const SEED = process.env.A11Y_SEED === '1';
const email = makeEmail();
let seededProject: string | null = null;
/** The seeded store's slug, so the menu route (nonce policy since F-7) is covered too. */
let seededSlug = '';

test.beforeAll(async () => {
  if (!SEED) return;
  await cleanupTestUser(email); // a stale run must not collide on the unique slug
  const user = await createTestUser(email);
  const slug = `e2e-a11y-${Date.now() % 1_000_000}`;
  seededSlug = slug;
  const { data: proj, error } = await admin
    .from('projects')
    .insert({ name: 'A11Y Test', slug, currency: 'BHD', primary_color: '#4338CA', is_active: true })
    .select('id')
    .single();
  if (error || !proj) throw new Error(`seeding project failed: ${error?.message}`);
  seededProject = proj.id;
  await admin.from('staff_members').insert({ project_id: proj.id, user_id: user.id, role: 'owner' });
  const { data: cat } = await admin
    .from('categories')
    .insert({ project_id: proj.id, name: 'مشروبات', sort_order: 0 })
    .select('id')
    .single();
  await admin.from('products').insert({
    project_id: proj.id, name: 'موهيتو', price: 1.5, category_id: cat!.id, is_available: true,
  });
  // number is NOT NULL with no default — the old insert named a column that does not
  // exist ('name') and silently failed, so the seeded store had no table at all.
  const { data: table1 } = await admin
    .from('tables')
    .insert({ project_id: proj.id, number: 1, slug: 'table-1', seats: 4 })
    .select('id')
    .single();

  // GUARD-01 (2026-12-31): the four Major a11y fixes are STATE-specific — a sold-out
  // card, a busy table, an order row — and the plain routes never rendered those states.
  // Seed them so the gate would fail if any of the four regressed.
  await admin.from('products').insert({
    project_id: proj.id, name: 'صنف منتهي', price: 1.2, category_id: cat!.id, is_available: true, stock: 0,
  });
  const { data: busyTable } = await admin
    .from('tables')
    .insert({ project_id: proj.id, number: 2, slug: 'table-2', seats: 2 })
    .select('id')
    .single();
  if (busyTable) {
    await admin.from('table_sessions').insert({ project_id: proj.id, table_id: busyTable.id });
  }
  const businessDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bahrain' }).format(new Date());
  await admin.from('orders').insert({
    project_id: proj.id,
    business_date: businessDate,
    status: 'pending',
    total_amount: 1.5,
    guest_label: 'ضيف الاختبار',
    table_id: busyTable?.id ?? table1?.id ?? null,
  });
});

test.afterAll(async () => {
  if (!SEED) return;
  // Project-scoped, children-first deletes, then the user - the same contract the other specs
  // rely on. Verified after the run: no e2e-a11y-* project and no e2e-*@dokan.test user remain.
  // table_sessions has no project-scoped cascade path in cleanupTestUser — delete it
  // first or the tables delete (and then the project delete) is blocked by the FK.
  if (seededProject) {
    await admin.from('table_sessions').delete().eq('project_id', seededProject);
  }
  await cleanupTestUser(email);
});

async function signIn(page: import('@playwright/test').Page) {
  const cookies = await getAuthCookies(email, TEST_PASSWORD);
  await page.context().addCookies(cookies);
}
const AUTHED_ROUTES = ['/dashboard/pos', '/dashboard/orders', '/dashboard/kitchen'];

async function analyze(page: import('@playwright/test').Page, route: string) {
  // `load`, not `domcontentloaded`: the first run of the suite failed on the menu route and passed in
  // isolation, i.e. axe was measuring a page before its stylesheet had settled (the route is dynamic
  // now, so the first request pays a render). A gate that flakes is a gate people learn to ignore, so
  // the wait is explicit and the readiness is asserted rather than hoped for.
  const response = await page.goto(route, { waitUntil: 'load' });
  await page.waitForFunction(() => document.styleSheets.length > 0);
  await page.waitForTimeout(250); // let webfonts/inline styles settle before measuring
  // A redirect away from the requested route means we are measuring a different page.
  const landed = new URL(page.url()).pathname;
  // ...and an ERROR page is not the page under test either. Without this the gate read
  // Next's "Internal Server Error" document (which has no <title>) as a document-title
  // violation of the menu page - a real failure reported for the wrong reason. A route that
  // cannot render must say "cannot render", not "has an accessibility defect".
  const status = response?.status() ?? 0;
  const errorPage = await page.locator('text=Internal Server Error').count();
  // /update-password redirects to /login without a recovery session, and the
  // redirect can land DURING the analysis («Execution context was destroyed»).
  // Settle on the final document and retry once — a gate that flakes on a
  // redirect is a gate people learn to ignore.
  const run = () =>
    new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
  let results;
  try {
    results = await run();
  } catch {
    await page.waitForLoadState('load');
    await page.waitForTimeout(400);
    results = await run();
  }
  return { landed, status, errorPage, results };
}

// Wave 5: the same route at three widths. A control can pass axe at 1280 and
// fail at 390 (clipped labels, 0-height targets), and the phone is the majority
// of the traffic — one viewport was a gate with a blind spot.
const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1280, height: 900 },
];

for (const route of PUBLIC_ROUTES) {
  for (const vp of VIEWPORTS) test(`axe: ${route} @${vp.name} has no serious or critical violations`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    const { results, status, errorPage } = await analyze(page, route);
    expect(status, `${route} must render, not error (HTTP ${status})`).toBeLessThan(400);
    expect(errorPage, `${route} rendered an error page`).toBe(0);
    const blocking = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''));
    expect(
      blocking,
      JSON.stringify(blocking.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })), null, 2)
    ).toEqual([]);
  });
}

// A missing E2E_MENU_PATH is a NAMED skip, so the gate never looks greener than it is.
test('axe: public menu URL - set E2E_MENU_PATH to include it', async () => {
  test.skip(!MENU_PATH, 'E2E_MENU_PATH is not set');
});

for (const route of AUTHED_ROUTES) {
  for (const vp of VIEWPORTS) test(`axe: ${route} @${vp.name} has no serious or critical violations`, async ({ page }) => {
    test.skip(!SEED, 'set A11Y_SEED=1 to seed a store and sign in');
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await signIn(page);
    const { landed, results, status, errorPage } = await analyze(page, route);
    test.skip(!landed.startsWith(route), `not signed in - ${route} redirected to ${landed}`);
    expect(status, `${route} must render, not error (HTTP ${status})`).toBeLessThan(400);
    expect(errorPage, `${route} rendered an error page`).toBe(0);
    const blocking = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''));
    expect(
      blocking,
      JSON.stringify(blocking.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })), null, 2)
    ).toEqual([]);
  });
}

// Owner decision 6 names "checkout" alongside /dashboard/pos. In the POS that surface is the
// cart drawer (where the T8 tab-role and T9 aria-busy work lives), so it is measured OPEN.

// GUARD-01 (2026-12-31): the four Major a11y fixes live in states the plain dashboard
// routes do not render. Each case asserts the state is actually on the page, then axe.
for (const { route, label, ready } of [
  { route: '/dashboard/products', label: 'sold-out product card', ready: 'text=خلص' },
  // The chip's visible text is «02» — the table's NAME only exists in its aria-label.
  { route: '/dashboard/tables', label: 'floor plan with a busy table', ready: 'text=طاولة 2' },
  { route: '/dashboard/orders', label: 'order card in the list', ready: 'button[data-order-number]' },
] as const) {
  test(`axe: ${label} @phone has no serious or critical violations`, async ({ page }) => {
    test.skip(!SEED, 'set A11Y_SEED=1 to seed a store and sign in');
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page);
    const { landed, results, status, errorPage } = await analyze(page, route);
    test.skip(!landed.startsWith(route), `not signed in - ${route} redirected to ${landed}`);
    expect(status, `${route} must render (HTTP ${status})`).toBeLessThan(400);
    expect(errorPage, `${route} rendered an error page`).toBe(0);
    expect(
      await page.locator(ready).count(),
      `state "${ready}" is not on ${route} — the guard would pass vacuously`
    ).toBeGreaterThan(0);
    const blocking = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''));
    expect(
      blocking,
      JSON.stringify(blocking.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })), null, 2)
    ).toEqual([]);
  });
}

// GUARD-02 (2026-12-31): a store without a logo used to drop og:image entirely on its
// three public surfaces (the metadata spread removed the layout's card too).
test('og:image is present on the storefront, menu and pickup of a logo-less store', async ({ page }) => {
  test.skip(!SEED, 'set A11Y_SEED=1 to seed a store');
  for (const route of [`/${seededSlug}`, `/${seededSlug}/menu/table-1`, `/${seededSlug}/pickup`]) {
    await page.goto(route, { waitUntil: 'load' });
    const content = await page.locator('meta[property="og:image"]').first().getAttribute('content');
    expect(content, `${route} has no og:image`).toBeTruthy();
  }
});

test('axe: the seeded store menu has no serious or critical violations', async ({ page }) => {
  test.skip(!SEED, 'set A11Y_SEED=1 to seed a store');
  await page.setViewportSize({ width: 390, height: 844 });
  // The route a customer actually lands on after scanning a table QR; it renders under the
  // nonce CSP since F-7 and was only ever measured via the optional E2E_MENU_PATH.
  const { results, status, errorPage } = await analyze(page, `/${seededSlug}/menu/table-1`);
  expect(status).toBeLessThan(400);
  expect(errorPage).toBe(0);
  const blocking = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''));
  expect(
    blocking,
    JSON.stringify(blocking.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })), null, 2)
  ).toEqual([]);
});


test('axe: the POS cart drawer has no serious or critical violations', async ({ page }) => {
  test.skip(!SEED, 'set A11Y_SEED=1 to seed a store and sign in');
  await signIn(page);
  await page.goto('/dashboard/pos', { waitUntil: 'domcontentloaded' });
  // Wait for the SEEDED product, not for "a button": the POS shell renders plenty of chrome
  // before the menu items arrive, and `waitForSelector('button')` resolved to 14 elements and
  // said nothing about whether the grid was ready.
  const product = page.getByText('\u0645\u0648\u0647\u064a\u062a\u0648').first();
  await product.waitFor({ state: 'visible', timeout: 20_000 });
  await product.click();
  await page.waitForTimeout(700); // let the drawer animate in
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const blocking = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''));
  await page.screenshot({ path: '/tmp/a11y-pos-cart.png' });
  expect(
    blocking,
    JSON.stringify(blocking.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })), null, 2)
  ).toEqual([]);
});

test('screenshot: the POS for the visual review', async ({ page }) => {
  test.skip(!SEED, 'set A11Y_SEED=1 to seed a store and sign in');
  await signIn(page);
  await page.goto('/dashboard/pos', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: '/tmp/a11y-pos.png', fullPage: true });
});

// The plan's visual review names the products modal specifically - it is the audit's worst label
// case (T1 #3), so the after-shape of that fix is worth an image and not just a lint result.
test('screenshot: the products modal for the visual review', async ({ page }) => {
  test.skip(!SEED, 'set A11Y_SEED=1 to seed a store and sign in');
  await signIn(page);
  await page.goto('/dashboard/products', { waitUntil: 'domcontentloaded' });
  const add = page.getByRole('button', { name: /\u0645\u0646\u062a\u062c \u062c\u062f\u064a\u062f|\u0625\u0636\u0627\u0641\u0629 \u0645\u0646\u062a\u062c/ }).first();
  if (await add.count()) {
    await add.click();
    await page.waitForTimeout(900); // the modal animates and lazy-mounts the form
  }
  // Measure it too: the modal is where the 12 orphaned labels and the fieldset/legend group live.
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const blocking = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''));
  await page.screenshot({ path: '/tmp/a11y-products-modal.png', fullPage: false });
  expect(blocking, JSON.stringify(blocking.map((v) => ({ id: v.id, impact: v.impact })), null, 2)).toEqual([]);
});

// A money value that is wider than the card it sits in gets an ellipsis (or spills past the
// border) instead of wrapping — and BHD formats to three decimals, so this only bites on a phone.
// Measured on production 2026-12-22: the analytics KPI was CLIPPED at 320/360/390 and the unpaid
// total left its card by 14px, neither of which axe reports.
test('no clipped or overflowing text at 320/360/390', async ({ page }) => {
  test.skip(!SEED, 'set A11Y_SEED=1 to seed a store and sign in');
  await signIn(page);
  const routes = [
    '/dashboard',
    '/dashboard/orders',
    '/dashboard/unpaid',
    '/dashboard/analytics',
    '/dashboard/settings',
    '/dashboard/kitchen',
  ];
  const findings: string[] = [];
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of routes) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(400);
      const hits = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const out: string[] = [];
        for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
          if (el.classList.contains('sr-only')) continue;
          const text = (el.textContent ?? '').trim();
          if (!text) continue;
          // A deliberate horizontal scroller (the filter tabs, the table rows) is not a defect.
          let p: HTMLElement | null = el;
          let scroller = false;
          while (p) {
            const ox = getComputedStyle(p).overflowX;
            if (ox === 'auto' || ox === 'scroll') { scroller = true; break; }
            p = p.parentElement;
          }
          if (scroller) continue;
          const over = el.scrollWidth - el.clientWidth;
          if (over <= 1) continue;
          // (a) clipped means the text is really cut off
          let clipped = false;
          let q: HTMLElement | null = el;
          while (q) {
            const ox = getComputedStyle(q).overflowX;
            if (ox === 'hidden' || ox === 'clip') { clipped = true; break; }
            q = q.parentElement;
          }
          // (b) or it left the card it belongs to
          const r = el.getBoundingClientRect();
          let host: HTMLElement | null = el.parentElement;
          let box = { left: 0, right: vw };
          while (host) {
            const cs = getComputedStyle(host);
            if (parseFloat(cs.borderTopLeftRadius) >= 6 && parseFloat(cs.paddingLeft) >= 8) {
              const hr = host.getBoundingClientRect();
              box = { left: hr.left, right: hr.right };
              break;
            }
            host = host.parentElement;
          }
          const outside = r.width > 0 && (r.left < box.left - 0.5 || r.right > box.right + 0.5);
          if (!clipped && !outside) continue;
          out.push(
            `${clipped ? 'CLIPPED' : 'OUTSIDE-BOX'} ${over}px ${el.tagName.toLowerCase()}.` +
              `${String(el.className).split(' ').slice(0, 2).join('.')} - "${text.slice(0, 30)}"`
          );
        }
        return out.slice(0, 4);
      });
      for (const h of hits) findings.push(`@${width} ${route} :: ${h}`);
    }
  }
  expect(findings, findings.join('\n')).toEqual([]);
});
