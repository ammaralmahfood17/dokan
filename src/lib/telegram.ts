import * as Sentry from '@sentry/nextjs';
import { createAdminClient } from './supabase/admin';

/**
 * Platform-wide Telegram bot for order alerts.
 * One bot serves ALL projects — each project links chats (owner/staff/group)
 * via telegram_links; order routes call sendTelegramAlert() which posts to
 * every linked chat_id. Works app-closed on iOS + Android, zero cost.
 */
const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
export const TELEGRAM_BOT_USERNAME =
  process.env.TELEGRAM_BOT_USERNAME || 'dokanplatformchat_bot';

export interface TelegramOrderAlert {
  orderNumber: number;
  totalText: string;
  tableNumber?: number;
  context?: string; // e.g. POS order type (مقعد/سفري)
}

async function callTelegram(method: string, body: Record<string, unknown>) {
  if (!TOKEN) return null;
  try {
    const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => null)) as {
      ok: boolean;
      description?: string;
      error_code?: number;
      /** Present on 429: how many seconds Telegram wants before the next call. */
      parameters?: { retry_after?: number };
    } | null;
    // Telegram answers 200 with {ok:false} for a blocked bot / bad chat, so res.ok alone is not
    // enough — nothing else in the file inspects the result, and a silent failure is a merchant
    // who never hears an order arrived.
    if (!res.ok || !json?.ok) {
      console.error('[telegram] send failed', method, res.status, json?.description ?? 'no body');
    }
    return json;
  } catch {
    return null;
  }
}

/**
 * A chat that no longer exists cannot be fixed by trying again: the bot was
 * blocked or kicked, or the account was deleted. Telegram is explicit about it
 * (403, or 400 "chat not found" / "user is deactivated"), so the link row is
 * dropped instead of failing on every order for the rest of the account's life.
 */
function isDeadChat(result: { description?: string; error_code?: number } | null): boolean {
  if (!result) return false;
  if (result.error_code === 403) return true;
  return /chat not found|user is deactivated|bot was kicked|bot was blocked|peer_id_invalid/i.test(
    result.description ?? ''
  );
}

/** Cap on the 429 wait — the alert is awaited inside the order request. */
const MAX_RETRY_WAIT_MS = 2_000;

/**
 * One alert to one chat, with the two failures that are worth a second attempt:
 *
 *   • no answer (network error, 5xx) → retry immediately;
 *   • 429 rate limit → wait what Telegram asks (`parameters.retry_after`), capped,
 *     then retry once. Without this a burst of orders counted the throttled chat
 *     as a hard failure and the merchant simply never got that alert.
 *
 * A retry can duplicate a message when the first call actually landed and only the
 * response was lost. That is the accepted trade: a duplicate order line is better
 * than a missed one.
 */
async function deliverToChat(body: Record<string, unknown>) {
  let result = await callTelegram('sendMessage', body);
  if (!result) result = await callTelegram('sendMessage', body);
  if (result && !result.ok && result.error_code === 429) {
    const seconds = Math.min(Number(result.parameters?.retry_after ?? 1) || 1, MAX_RETRY_WAIT_MS / 1000);
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    result = await callTelegram('sendMessage', body);
  }
  return result;
}

/**
 * Every chat linked to the project that is still allowed to hear from us.
 * Per-staff telegram pref: user-linked chats respect notify_telegram.
 * Group chats and legacy links (user_id NULL) are project-level — always on.
 * Ex-staff (no staff_members row) default to FALSE so removed members stop
 * receiving order numbers + amounts.
 */
async function telegramRecipients(projectId: string) {
  const admin = createAdminClient();
  const { data: links } = await admin
    .from('telegram_links')
    .select('chat_id, user_id')
    .eq('project_id', projectId);

  if (!links?.length) return [];

  const { data: staffPrefs } = await admin
    .from('staff_members')
    .select('user_id, notify_telegram')
    .eq('project_id', projectId);
  const telegramPref = new Map(
    (staffPrefs ?? []).map((staff) => [
      staff.user_id,
      staff.notify_telegram !== false,
    ])
  );
  return links.filter(
    (link) => !link.user_id || telegramPref.get(link.user_id) === true
  );
}

/**
 * Fan a plain text alert out to every eligible chat of the project.
 *
 * Failures are REPORTED, not swallowed: a Telegram alert that never lands means a merchant
 * never heard their order, and until 2026-10-18 this module had no Sentry hook at all while
 * every caller wrapped it in `.catch(() => {})` — a dead bot looked exactly like a quiet shift.
 * Report the first error per run (a revoked token fails every chat identically) plus a
 * total-loss error when nobody received anything.
 */
async function broadcast(projectId: string, text: string) {
  if (!TOKEN) {
    Sentry.captureMessage('[Telegram] TELEGRAM_BOT_TOKEN is not configured — alerts cannot be sent', 'warning');
    return { sent: 0, failed: 0 };
  }
  const recipients = await telegramRecipients(projectId);
  if (!recipients.length) return { sent: 0, failed: 0 };

  let sent = 0;
  let failed = 0;
  let firstError: string | null = null;
  const deadChats: string[] = [];
  for (const link of recipients) {
    const body = { chat_id: link.chat_id, text, disable_web_page_preview: true };
    // One retry on a Telegram blip is handled in deliverToChat (network/5xx plus
    // 429 with its retry_after); a dead chat is a different failure that the
    // retry simply confirms. Verified failures in the wild read exactly like
    // this — "1/4 alert deliveries failed: network error" — and the alert never
    // landed for that staff member.
    const result = await deliverToChat(body);
    if (result?.ok) {
      sent++;
      continue;
    }
    failed++;
    firstError ??= result?.description || 'network error';
    if (isDeadChat(result)) deadChats.push(link.chat_id);
  }
  // Drop links the bot can never deliver to again (blocked/kicked/deleted), so
  // the next order does not spend a round trip on a chat that is gone.
  if (deadChats.length) {
    const admin = createAdminClient();
    await admin
      .from('telegram_links')
      .delete()
      .eq('project_id', projectId)
      .in('chat_id', deadChats);
  }
  if (failed > 0) {
    Sentry.captureMessage(
      `[Telegram] ${failed}/${recipients.length} alert deliveries failed for project ${projectId}: ${firstError}`,
      failed === recipients.length ? 'error' : 'warning'
    );
  }
  return { sent, failed };
}

/**
 * A plain, non-order notice to the project's chats — the alert channel talking
 * about itself. It uses the same recipients and per-staff prefs as an order
 * alert, so a merchant who silenced Telegram does not get it either.
 * MUST be awaited (Vercel freezes the function on response return).
 */
export async function sendTelegramNotice(
  projectId: string,
  text: string
): Promise<{ sent: number; failed: number }> {
  return broadcast(projectId, text);
}

/**
 * Customer-initiated service request (call waiter / request the bill) from the
 * table menu. Same recipients and prefs as an order alert.
 * MUST be awaited (Vercel freezes the function on response return).
 */
export async function sendTelegramServiceAlert(
  projectId: string,
  alert: { kind: 'waiter' | 'bill'; tableNumber?: number; projectName?: string }
): Promise<{ sent: number; failed: number }> {
  const headline = alert.kind === 'waiter' ? '🔔 طلب موظف' : '🧾 طلب فاتورة';
  const text = [
    headline,
    ...(alert.projectName ? [alert.projectName] : []),
    ...(alert.tableNumber !== undefined ? [`الطاولة ${alert.tableNumber}`] : []),
  ].join('\n');
  return broadcast(projectId, text);
}

/**
 * Send an order alert to every chat linked to the project.
 * Silently skips when the bot token is not configured or no chats are linked.
 * MUST be awaited (Vercel freezes the function on response return).
 */
export async function sendTelegramAlert(
  projectId: string,
  alert: TelegramOrderAlert
): Promise<{ sent: number; failed: number }> {
  if (!TOKEN) return { sent: 0, failed: 0 };

  const text = [
    '🔔 طلب جديد',
    `الطلب #${alert.orderNumber}`,
    `المبلغ: ${alert.totalText}`,
    ...(alert.tableNumber !== undefined ? [`الطاولة ${alert.tableNumber}`] : []),
    ...(alert.context ? [alert.context] : []),
  ].join('\n');
  return broadcast(projectId, text);
}

/**
 * A deliberately-labelled test alert, fanned out through the same recipient filter as a real
 * order so the test proves the wiring rather than bypassing it. The «🧪» prefix keeps a live
 * shift from mistaking it for a customer order.
 */
export async function sendTelegramTestAlert(projectId: string) {
  return broadcast(projectId, '🧪 تنبيه تجريبي من الإعدادات — لو وصلك هذا، إشعارات تيليجرام تعمل. تجاهله.');
}

/** Reply to a chat (used by the webhook to confirm/cancel a link). */
export async function replyToChat(chatId: string, text: string) {
  return callTelegram('sendMessage', { chat_id: chatId, text });
}
