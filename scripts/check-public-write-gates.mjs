#!/usr/bin/env node
/**
 * Guardrail — every service-role route must have a documented gate (audit T2 #1 and #3).
 *
 * The two worst findings of the backend audit were the SAME class: a public route that used
 * `createAdminClient()` (service role, RLS bypassed) and authorised the caller with something
 * guessable — a published table slug. Nothing in the build could have noticed a new one.
 *
 * This script fails CI when a route imports the service-role client without being listed
 * below. Being listed is a deliberate act with a written gate, which is exactly the review
 * step that was missing.
 *
 * It also fails on a STALE entry (a listed route that no longer exists), so the list cannot
 * rot into fiction — `api/public/bill` and `api/public/waiter` were deleted outright by owner
 * decision, and their entries were removed rather than kept "for later".
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** route key -> the gate that authorises it. Keep the reason short and true. */
const ALLOW = {
  // ── public (no session) ─────────────────────────────────────────────────────
  'api/public/order': 'table scan token required; per-(project,IP) + per-IP limits, tighter tokenless budget in the rollout window',
  'api/public/order-status': 'order uuid + tenant join; per-IP/per-order limits; returns status + the daily order number only, never amounts or identity',
  'api/public/my-orders': 'device guest uuid (v4, project-scoped) + per-guest/per-IP limits; read-only last 10 orders, no name, table or payment fields',
  'api/public/push/subscribe': 'order uuid as the only credential + 12h freshness + active store; 20/h per IP + 6/h per order; push-provider allow-list; writes a delivery address, reads nothing back',
  // PROD-05: the read-only loyalty card. Token in the URL, hash in the DB.
  'api/public/loyalty-card': 'project slug + 64-hex token (looked up by its sha256); read-only: name, stamp balance, last 10 entries — no phone, no write; per-IP 60/min + per-token 60/min',
  // PROD-04: «أرسلت التحويل». Records a claim only; table needs the scan token, car the order uuid.
  'api/public/payment-claim': 'table: scan token (requireTableToken + resolve_table_by_token + slug match, same rule as order) or car: order uuid; records payment_claimed_at only (no money state); per-IP 30/min + per-order/table 6/10min; idempotent',
  // PROD-02b: «وصلت». A one-way boolean transition on a car-pickup order, idempotent.
  'api/public/arrived': 'order uuid + project slug join (same unguessable uuid as order-status); fresh (12h) car-pickup order only; per-IP 30/min + per-order 10/10min; writes only arrived_at, returns {ok, already}',
  // PROD-02a: the pre-order wait estimate. Three aggregate numbers, nothing else.
  'api/public/wait-estimate': 'project slug + public store; returns only {ahead, etaMinutes, busy} (no id, name, item or amount); per-IP 120/min + per-slug 600/min; read-only',
  'api/public/service-request-status': 'unforgeable request uuid (handed only to the caller) + project slug join + is_active; read-only boolean, no writes and no PII',
  // Phase 3: the pickup board. Public by design (a TV on a wall), numbers only.
  'api/public/status-board': 'project slug + public store; returns daily order NUMBERS and their state only (no name, phone, item or amount); per-IP + per-slug limits; same-day scope; read-only',
  'api/auth/signup': 'unauthenticated by design; Turnstile (fail-closed in prod) + 3/min per email + 10/h per IP',
  'api/vitals': 'unauthenticated by design; 60/min per IP, clamped value',
  'api/telegram/webhook': 'x-telegram-bot-api-secret-token header + per-chat limit',
  'api/health': 'reads only; the detailed briefing requires the HEALTH_TOKEN bearer',
  // ── authenticated (getUser + membership re-checked at mutation time) ────────
  'api/pos/order': 'getUser() + project membership; per-user limit',
  // §8 of the 2026-12-27 audit: the worker re-points a rotated push endpoint. The service role
  // is used only to move rows this user already owns (user_id = auth.uid() AND endpoint = the
  // old one), the new endpoint must pass the same push-provider allow-list as /push/subscribe,
  // and a signed-out caller gets 401 before any read.
  'api/push/resubscribe': 'getUser() + rows scoped to that user_id + endpoint allow-list',
  // H4: the service role re-binds an existing endpoint row (UNIQUE(endpoint)) after the same
  // getUser + membership + 10/hour limit that guards the session path, and the endpoint must
  // pass the push-provider allow-list (C2) before it is written.
  'api/push/subscribe': 'getUser() + project membership + 10/hour per user + push-provider allow-list',
  'api/pos/order/[orderId]/split': 'getUser() + staff membership + active store + 20/min; one split_order transaction (lines, totals, ledger, audit)',
  'api/pos/order/[orderId]': 'getUser() + membership + subscription/archive + 60/min; modify_order_items RPC locks the order',
  'api/pos/cancel': 'getUser() + project membership; single status-transition RPC',
  'api/staff/order-ready': 'getUser() + staff_members membership of the order project (non-members get the same 404 as an unknown id) + the order must already be ready; 60/min per user; fans out to that order\'s guest subscriptions only',
  'api/onboarding/project': 'getUser() + 3/hour per user; transactional RPC',
  'api/telegram/link': 'requireMembership() getUser + staff_members membership; service role scoped to project_id only to purge expired codes',
  'api/super-admin/archive-project': 'is_super_admin() + rate limit + super_admin_audit_log',
  'api/super-admin/confirm-user': 'is_super_admin() + rate limit + super_admin_audit_log (user.confirm)',
  'api/super-admin/create-project': 'is_super_admin() + rate limit + super_admin_audit_log',
  'api/super-admin/deactivate': 'is_super_admin() + rate limit + super_admin_audit_log',
  // Audit 2026-12-10: the mirror of deactivate; withSuperAdmin re-checks the caller
  // and every activation is written to super_admin_audit_log ("project.activate").
  'api/super-admin/activate': 'is_super_admin() + rate limit + super_admin_audit_log',
  'api/super-admin/hard-delete-project': 'is_super_admin() + typed project name + audit log',
  'api/super-admin/record-payment': 'is_super_admin() + rate limit + idempotency key + audit log',
  'api/super-admin/renew': 'is_super_admin() + rate limit + audit log',
  // Reached through withSuperAdmin (the wrapper builds the service-role client), so the
  // three lines above it are enforced by the same gate: 401 → 403 is_super_admin() →
  // throttle keyed on the admin's user id.
  'api/super-admin/impersonate': 'is_super_admin() + rate limit + 30-min non-refreshable target session + audit log',
};

const files = execSync("git ls-files 'src/app/api/**/route.ts'").toString().trim().split('\n');
const keyOf = (f) => f.replace(/^src\/app\//, '').replace(/\/route\.ts$/, '');

const serviceRole = [];
for (const f of files) {
  const code = readFileSync(f, 'utf8');
  // Either the route builds the service-role client itself, or it hands the work to
  // withSuperAdmin() — which builds one and passes it in. Both are the same privilege, so
  // both must be listed; the second form was invisible here until 2026-10-13.
  if (code.includes('createAdminClient') || code.includes('withSuperAdmin(')) serviceRole.push(keyOf(f));
}

const undocumented = serviceRole.filter((k) => !ALLOW[k]);
const stale = Object.keys(ALLOW).filter((k) => !serviceRole.includes(k));

if (undocumented.length) {
  console.error(
    '::error::service-role route(s) without a documented gate:\n  - ' +
      undocumented.join('\n  - ') +
      '\nAdd each to ALLOW in scripts/check-public-write-gates.mjs WITH its gate, or stop using the service role there.'
  );
}
if (stale.length) {
  console.error(
    '::error::stale allow-list entry/entries (the route no longer uses createAdminClient or was deleted):\n  - ' +
      stale.join('\n  - ') +
      '\nRemove them so the list keeps describing reality.'
  );
}
if (undocumented.length || stale.length) process.exit(1);

console.log(
  `ok — ${files.length} route handlers checked, ${serviceRole.length} service-role routes, all with a documented gate`
);
