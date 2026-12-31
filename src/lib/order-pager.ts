import type { OrderStatus } from './types';

/**
 * «منادي الزبون» — the pure rules behind the customer status screen.
 *
 * WHY THIS FILE EXISTS. The customer success screen already owns a tuned polling
 * loop, but it gives up after 108 attempts (~13 min) and lives inside a client
 * component that `vitest` (environment: 'node') cannot exercise. The pager page
 * must stay open for a whole wait, so its rules are lifted here as pure
 * functions: the screen stays thin, and every decision below is testable.
 */

export type PagerPhase = 'waiting' | 'preparing' | 'ready' | 'done' | 'cancelled';

export function pagerPhase(status: OrderStatus): PagerPhase {
  switch (status) {
    case 'pending':
      return 'waiting';
    case 'preparing':
      return 'preparing';
    case 'ready':
      return 'ready';
    case 'delivered':
      return 'done';
    case 'cancelled':
      return 'cancelled';
  }
}

export type PollPlan = { delayMs: number };

/**
 * Which of the three progress steps this phase lights up; -1 means the stepper
 * has nothing to say (a cancelled order is not "step 0"). Kept here so the
 * pager and the success screen cannot disagree about what "ready" looks like.
 */
export function pagerStepIndex(phase: PagerPhase): number {
  switch (phase) {
    case 'waiting':
      return 0;
    case 'preparing':
      return 1;
    case 'ready':
    case 'done':
      return 2;
    case 'cancelled':
      return -1;
  }
}

/** Fast window: the first ~2 minutes, when the customer is watching the screen. */
export const POLL_FAST_MS = 2_500;
/** After the fast window, the wait is ordinary — 10s is enough to feel live. */
export const POLL_STEADY_MS = 10_000;
/** Half an hour in, the order is either late or forgotten: stop spending polls. */
export const POLL_SLOW_MS = 30_000;
export const POLL_FAST_ATTEMPTS = 48;
export const POLL_SLOW_AFTER_MS = 30 * 60_000;
export const POLL_BACKOFF_MAX_MS = 60_000;

/**
 * The pager plans ONE poll at a time and NEVER stops: this page is the customer's
 * place in the queue, and a frozen «قيد التحضير» is worse than no page at all.
 * (The success screen's 108-attempt cap is correct there — the screen is
 * disposable — and wrong here.)
 *
 * `failures` is the number of consecutive failed polls; it doubles the delay so a
 * dead network costs one request per minute instead of twenty-four.
 */
export function nextPollPlan(attempt: number, elapsedMs: number, failures: number): PollPlan {
  const base =
    attempt < POLL_FAST_ATTEMPTS
      ? POLL_FAST_MS
      : elapsedMs < POLL_SLOW_AFTER_MS
        ? POLL_STEADY_MS
        : POLL_SLOW_MS;

  if (failures <= 0) return { delayMs: base };

  // Cap the exponent at 5 (32×, one minute from the fast cadence) before the
  // clamp: without it a long offline stretch computes 2**n for arbitrarily large n.
  const escalated = base * 2 ** Math.min(failures, 5);
  return { delayMs: Math.min(POLL_BACKOFF_MAX_MS, escalated) };
}

/**
 * Ring exactly once, on the transition INTO ready. A re-render, a re-poll that
 * still says ready, or a readiness we already announced must never ring again.
 */
export function shouldAlert(prev: PagerPhase | null, next: PagerPhase, alerted: boolean): boolean {
  return !alerted && next === 'ready' && prev !== 'ready';
}

/** The vibration pattern that says «جاهز» without needing the screen. */
export function ringPattern(): number[] {
  return [300, 150, 300, 150, 600];
}

export type PermissionPlan = { action: 'ask' } | { action: 'unsupported' };

/**
 * iOS delivers Web Push ONLY to a home-screen install. `Notification.requestPermission()`
 * from a Safari tab is answered "denied" permanently, and a denied prompt cannot be
 * re-asked — so asking there burns the one chance the customer had. Installing the app
 * is a merchant thing (the customer orders in seconds and is never asked to install),
 * so an iPhone Safari tab simply gets no push prompt. Everything else asks inline.
 */
export function permissionPlan(opts: {
  isIos: boolean;
  installed: boolean;
  supported: boolean;
}): PermissionPlan {
  if (!opts.supported) return { action: 'unsupported' };
  if (opts.isIos && !opts.installed) return { action: 'unsupported' };
  return { action: 'ask' };
}

/** `base64url` VAPID key → the `Uint8Array` `pushManager.subscribe` expects. */
export function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(normalized);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}
