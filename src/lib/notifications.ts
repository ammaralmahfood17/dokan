import * as Sentry from '@sentry/nextjs';
import { createAdminClient } from './supabase/admin';

/**
 * Owner alerts go through an outbox row, not a direct POST.
 *
 * The request that caused the alert writes one row and returns; the notifier
 * worker beside the WhatsApp gateway claims it and delivers it. Two reasons:
 *
 *  1. A failed send is retried instead of lost. The old shape (a floating
 *     `.catch(() => {})` on a fetch) turned a dead channel into a quiet shift.
 *  2. The transport stops being a product decision. Tonight the worker speaks
 *     to a self-hosted gateway; at the first paying tenant it speaks to Meta's
 *     Cloud API. `notifications` does not change, and neither does any route.
 *
 * The message text is composed HERE, by the app that knows the currency and the
 * Arabic copy, and stored in `payload.text`. The worker is a dumb transport.
 */

export type OwnerAlertKind = 'order' | 'bill' | 'waiter' | 'test';

/**
 * MUST be awaited: Vercel freezes the function as soon as the response returns,
 * and a floating promise is a lost alert. Failures are reported, never thrown —
 * a notification problem must not turn a stored order into a customer error.
 */
export async function queueOwnerAlert(
  projectId: string,
  kind: OwnerAlertKind,
  text: string,
  dedupeKey?: string
): Promise<{ queued: boolean }> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.from('notifications').insert({
      project_id: projectId,
      kind,
      payload: { text },
      channels: ['whatsapp'],
      ...(dedupeKey ? { dedupe_key: dedupeKey } : {}),
    });

    // A duplicate dedupe_key is the row already being handled — not an error.
    if (error && error.code !== '23505') {
      console.error('[notifications] enqueue failed', kind, error.message);
      Sentry.captureException(error, { tags: { area: 'notifications', kind } });
      return { queued: false };
    }
    return { queued: true };
  } catch (err) {
    console.error('[notifications] enqueue threw', err);
    Sentry.captureException(err, { tags: { area: 'notifications', kind } });
    return { queued: false };
  }
}

/** New-order alert, same wording the Telegram path uses. */
export function orderAlertText(alert: {
  orderNumber: number;
  totalText: string;
  tableNumber?: number;
  context?: string;
}): string {
  return [
    '🔔 طلب جديد',
    `الطلب #${alert.orderNumber}`,
    `المبلغ: ${alert.totalText}`,
    ...(alert.tableNumber !== undefined ? [`الطاولة ${alert.tableNumber}`] : []),
    ...(alert.context ? [alert.context] : []),
  ].join('\n');
}

/** Customer-initiated request (call waiter / request the bill). */
export function serviceAlertText(alert: {
  kind: 'waiter' | 'bill';
  tableNumber?: number;
  projectName?: string;
}): string {
  return [
    alert.kind === 'waiter' ? '🔔 طلب موظف' : '🧾 طلب فاتورة',
    ...(alert.projectName ? [alert.projectName] : []),
    ...(alert.tableNumber !== undefined ? [`الطاولة ${alert.tableNumber}`] : []),
  ].join('\n');
}
