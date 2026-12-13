import * as Sentry from '@sentry/nextjs';
import { createAdminClient } from './supabase/admin';
import { getSiteUrl } from './site-url';
import { sendTelegramNotice } from './telegram';

/**
 * One «your last device died» notice per project per hour. Module-scoped, so it
 * resets with the lambda — the worst case is one extra message per cold start
 * during the first hour after the loss, not one per order.
 */
const allDevicesDeadReports = new Map<string, number>();

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

/**
 * The one VAPID bootstrap. Extracted so a second sender (the customer pager)
 * cannot drift from the staff path: a missing key must behave identically in
 * both, and the previous copy of this block sat inside one function.
 */
async function webpushClient() {
  const webpush = await import('web-push');
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!;
  const privateKey = process.env.VAPID_PRIVATE_KEY!;
  const contact =
    process.env.VAPID_CONTACT ||
    `mailto:admin@${new URL(getSiteUrl()).hostname}`;

  if (!publicKey || !privateKey) {
    console.warn('[Push] VAPID keys not configured — skipping');
    return null;
  }

  webpush.setVapidDetails(contact, publicKey, privateKey);
  return webpush;
}

/**
 * Send a push notification to all staff of a project
 * Returns { sent, failed } counts
 */
export async function sendPushToProject(
  projectId: string,
  payload: PushPayload
) {
  if (typeof window !== 'undefined') {
    // Called accidentally from client — silently skip.
    // NOTE: must check `window`, NOT `navigator` — Node 21+ (Vercel uses 24.x)
    // ships a global `navigator`, so that guard always fired server-side and
    // silently skipped every push in production.
    return { sent: 0, failed: 0 };
  }

  const webpush = await webpushClient();
  if (!webpush) return { sent: 0, failed: 0, cleaned: 0 };

  const admin = createAdminClient();

  // Only staff who opted in for push (notify_push) receive order alerts.
  // Fetch opted-in staff ids FIRST, then filter subscriptions — passing a
  // query builder into .in() throws "object is not iterable" (TypeError).
  const { data: optedInStaff } = await admin
    .from('staff_members')
    .select('user_id')
    .eq('project_id', projectId)
    .eq('notify_push', true);

  const optedInIds = (optedInStaff ?? []).map((staff) => staff.user_id);
  if (!optedInIds.length) return { sent: 0, failed: 0, cleaned: 0 };

  const { data: subs } = await admin
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth')
    .eq('project_id', projectId)
    .in('user_id', optedInIds);

  if (!subs?.length) return { sent: 0, failed: 0, cleaned: 0 };

  const results = await Promise.allSettled(
    subs.map((sub) =>
      webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        JSON.stringify(payload),
        { urgency: 'high' }
      )
    )
  );

  let sent = 0;
  let failed = 0;
  const expiredEndpoints: string[] = [];

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (r.status === 'fulfilled') {
      sent++;
    } else {
      failed++;
      // B7: web-push lacks TS types for the error object — narrow through
      // unknown instead of `as any` (keeps type safety at the boundary).
      const reason = r.reason as unknown as {
        statusCode?: number;
        body?: string;
        message?: string;
      };
      // The push FAILED — a failed delivery means a merchant never heard their
      // new order, which is a business-critical event. It must be visible in
      // production: report to Sentry (which is registered — see
      // src/instrumentation-client.ts and sentry.server.config.ts). The old
      // `NODE_ENV !== 'production'` guard made every real delivery failure
      // completely invisible, so a broken VAPID key or an expired endpoint
      // looked identical to success from the outside.
      Sentry.captureMessage(
        `[Push] delivery failed: ${reason?.statusCode ?? 'no status'} ${
          reason?.body || reason?.message || 'unknown'
        }`,
        { level: reason?.statusCode === 410 || reason?.statusCode === 404 ? 'info' : 'warning' }
      );
      // Keep the per-subscription line for local debugging only — in
      // production it is pure noise on top of the Sentry event.
      if (process.env.NODE_ENV !== 'production') {
        console.log('[Push] sub', i, 'FAILED —', reason?.statusCode, reason?.body || reason?.message);
      }
      if (reason?.statusCode === 410 || reason?.statusCode === 404) {
        expiredEndpoints.push(subs[i].endpoint);
      }
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    console.log('[Push] result — sent:', sent, 'failed:', failed, 'cleaned:', expiredEndpoints.length);
  }

  // A run where EVERY notification failed means the merchant heard nothing at
  // all — that is an outage, not per-subscription noise, and it is invisible
  // without this. The per-submission failures above are already reported, so
  // this fires only for the total-loss case.
  if (subs.length > 0 && sent === 0) {
    Sentry.captureMessage(
      `[Push] ALL ${failed} notification deliveries failed for project ${projectId} — merchant received nothing`,
      'error'
    );
  } else if (failed > expiredEndpoints.length) {
    // Only warn when a subscription failed for a reason OTHER than being expired.
    // An expired endpoint (410/404) is already reported at info level above and deleted
    // below, so warning about it on every order is noise: on 2026-10-16 one stale device
    // produced "1/2 deliveries failed" for an order the merchant's other device received.
    Sentry.captureMessage(
      `[Push] ${failed}/${subs.length} deliveries failed for project ${projectId}`,
      'warning'
    );
  }

  // Clean up expired subscriptions
  if (expiredEndpoints.length > 0) {
    await admin
      .from('push_subscriptions')
      .delete()
      .in('endpoint', expiredEndpoints);
  }

  // Every device was expired and has just been deleted. From the next order on,
  // this project has ZERO staff push — and until now that transition was silent:
  // the merchant heard nothing, the log said «410», and the only prompt was a
  // banner on a screen they may not open. Tell them on the channel that still
  // reaches them. Once per project per hour: a lunch rush must not turn a dead
  // device into twelve messages about it.
  if (subs.length > 0 && sent === 0 && expiredEndpoints.length === subs.length) {
    const now = Date.now();
    const last = allDevicesDeadReports.get(projectId) ?? 0;
    if (now - last >= 60 * 60 * 1000) {
      allDevicesDeadReports.set(projectId, now);
      await sendTelegramNotice(
        projectId,
        '⚠️ إشعارات المتصفح توقفت على كل الأجهزة المسجّلة — الطلبات الجديدة ما راح توصلك إلا هنا.\n' +
          'فعّلها من: لوحة التحكم ← الإعدادات ← إشعارات المتصفح.'
      ).catch(() => {});
    }
  }

  return { sent, failed, cleaned: expiredEndpoints.length };
}

/* ==========================================================================
   Customer pager — «خلّنا نناديك»
   ========================================================================== */

/**
 * One alert per project per hour. Zero subscriptions on a READY order is either
 * a feature nobody opted into yet (fine) or a dead push configuration (not
 * fine) — and only the first message helps; repeating it per order would bury
 * the signal under a lunch rush.
 */
const zeroSubscriberReports = new Map<string, number>();

function reportZeroSubscribers(projectId: string) {
  const now = Date.now();
  const last = zeroSubscriberReports.get(projectId) ?? 0;
  if (now - last < 60 * 60 * 1000) return;
  zeroSubscriberReports.set(projectId, now);
  Sentry.captureMessage(
    `[Push] order marked ready with ZERO customer subscriptions (project ${projectId})`,
    'warning'
  );
}

/**
 * Notify the CUSTOMER whose order just became ready.
 *
 * Deliberately separate from sendPushToProject: different table, no staff
 * opt-in, and the payload carries NO items, NO total and NO name — a stranger's
 * lock screen must not become a receipt. The order id is the only thing it adds
 * to the message, because it is the number the counter calls out.
 *
 * Runs only for an order that is ALREADY 'ready': this is a fan-out of a
 * committed transition, never the authority for it.
 */
export async function sendPushToGuestOrder(
  orderId: string
): Promise<{ sent: number; failed: number }> {
  // The kill switch: one env var, one minute, no deploy of code that differs.
  if (process.env.PAGER_DISABLED === '1') return { sent: 0, failed: 0 };

  const admin = createAdminClient();
  const { data: order } = await admin
    .from('orders')
    .select('id, project_id, order_number, status')
    .eq('id', orderId)
    .maybeSingle();

  if (!order || order.status !== 'ready') return { sent: 0, failed: 0 };

  const { data: project } = await admin
    .from('projects')
    .select('slug, name')
    .eq('id', order.project_id)
    .maybeSingle();

  if (!project) return { sent: 0, failed: 0 };

  const { data: subs } = await admin
    .from('guest_push_subscriptions')
    .select('endpoint, p256dh, auth')
    .eq('order_id', order.id)
    .gt('expires_at', new Date().toISOString());

  if (!subs?.length) {
    reportZeroSubscribers(order.project_id);
    return { sent: 0, failed: 0 };
  }

  const webpush = await webpushClient();
  if (!webpush) return { sent: 0, failed: 0 };

  const payload = JSON.stringify({
    title: project.name,
    body: `طلب رقم ${order.order_number} جاهز — تفضّل استلمه`,
    url: `/${project.slug}/order/${order.id}`,
    tag: `ready-${order.id}`,
  });

  const results = await Promise.allSettled(
    subs.map((sub) =>
      webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
        // TTL: a «جاهز» that arrives an hour late is a lie about the order's
        // state — 15 minutes is longer than any wait it can legitimately describe.
        { urgency: 'high', TTL: 900 }
      )
    )
  );

  let sent = 0;
  let failed = 0;
  const expiredEndpoints: string[] = [];

  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      sent += 1;
      return;
    }
    failed += 1;
    const reason = result.reason as unknown as { statusCode?: number; body?: string; message?: string };
    if (reason?.statusCode === 410 || reason?.statusCode === 404) {
      expiredEndpoints.push(subs[index].endpoint);
    } else {
      Sentry.captureMessage(
        `[Push] guest delivery failed: ${reason?.statusCode ?? 'no status'} ${
          reason?.body || reason?.message || 'unknown'
        }`,
        'warning'
      );
    }
  });

  if (expiredEndpoints.length > 0) {
    await admin.from('guest_push_subscriptions').delete().in('endpoint', expiredEndpoints);
  }

  return { sent, failed };
}
