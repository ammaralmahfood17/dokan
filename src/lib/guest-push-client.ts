import * as Sentry from '@sentry/nextjs';
import { urlBase64ToUint8Array } from '@/lib/order-pager';

/**
 * The customer's «خلّنا نناديك» opt-in, in one place.
 *
 * WHY IT EXISTS: the opt-in lived only inside the order-status page, so the
 * only way to be notified was to leave the menu's success screen and open the
 * status link — and the screens that promise «بترن لما يجهز» had no way to keep
 * that promise. Production showed the cost: 117 READY orders with ZERO customer
 * subscriptions, i.e. the feature was advertised and never actually opted into.
 *
 * iOS only delivers Web Push to an INSTALLED web app (Share → Add to Home
 * Screen); Safari in a tab exposes no PushManager, so `pushSupported()` is
 * false there and the caller must offer the install path instead of a dead
 * button that silently does nothing.
 */

export type GuestPushOutcome = 'done' | 'denied' | 'unsupported' | 'failed';

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(display-mode: standalone)').matches;
}

/** True when this browser can subscribe at all (an installed web app on iOS). */
export function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/**
 * Ask for the notification permission, subscribe this browser, and bind the
 * endpoint to the order. The server re-checks that the order exists, is under
 * 12h old and is not finished, so a stale screen cannot register a dead order.
 */
export async function subscribeGuestPush(orderId: string): Promise<GuestPushOutcome> {
  const outcome = await runSubscribe(orderId);
  // The pager's ceiling is often the PLATFORM, not the code: iOS delivers Web Push
  // only to an installed app, and a denied permission cannot be re-asked. Recording
  // the outcome is the only way to tell «nobody tapped» from «tapping is broken» —
  // production sat at zero subscriptions with no signal either way.
  if (outcome === 'failed') {
    Sentry.captureMessage('[Pager] opt-in failed', 'warning');
  } else {
    Sentry.addBreadcrumb({ category: 'pager', message: `opt-in ${outcome}`, level: 'info' });
  }
  return outcome;
}

async function runSubscribe(orderId: string): Promise<GuestPushOutcome> {
  if (!pushSupported()) return 'unsupported';
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return 'denied';

    const registration = await navigator.serviceWorker.ready;
    const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!key) return 'failed';

    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      // The helper allocates this buffer itself, so the ArrayBuffer assertion is
      // exact — the DOM signature only accepts ArrayBuffer, never SharedArrayBuffer.
      applicationServerKey: urlBase64ToUint8Array(key).buffer as ArrayBuffer,
    });

    const res = await fetch('/api/public/push/subscribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderId, subscription: subscription.toJSON() }),
    });
    return res.ok ? 'done' : 'failed';
  } catch {
    return 'failed';
  }
}
