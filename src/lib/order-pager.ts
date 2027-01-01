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
 * Which of the four progress steps this phase lights up; -1 means the stepper
 * has nothing to say (a cancelled order is not "step 0"). Kept here so the
 * pager and the success screen cannot disagree about what "ready" looks like.
 * `done` has a step of its own: a delivered order that still lights «جاهز» is
 * an order the product never lets end.
 */
export function pagerStepIndex(phase: PagerPhase): number {
  switch (phase) {
    case 'waiting':
      return 0;
    case 'preparing':
      return 1;
    case 'ready':
      return 2;
    case 'done':
      return 3;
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
 * The devmenu cadence while the screen is off: ask every 5 s because that is
 * exactly when «جاهز» has to ring — a poll that wakes half a minute late has
 * broken the promise (app.js:579).
 */
export const KEEPER_POLL_HIDDEN_MS = 5_000;

/**
 * Which interval the poll asks: the normal plan when the page is visible; a
 * fixed 5 s behind a locked screen — the keeper is the channel whose whole
 * reason to exist is that moment.
 */
export function keeperPollDelayMs(
  hidden: boolean,
  attempt: number,
  elapsedMs: number,
  failures: number
): number {
  if (hidden) return KEEPER_POLL_HIDDEN_MS;
  return nextPollPlan(attempt, elapsedMs, failures).delayMs;
}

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

/* ------------------------------------------------------------------ the keeper */

export type GuestReach = 'push' | 'keeper' | 'none';

/**
 * Which channel can reach the guest once he stops looking at the page.
 *
 * `permissionPlan` above answers «may we ask for Web Push here», and on an
 * iPhone Safari tab the answer is no — which used to read as «no channel at
 * all». It is not: a tab that keeps a looping (near-silent) audio element
 * alive stays running after the phone locks, so it can poll and ring like a
 * pager. That is the keeper, and this is the one place that decides between the
 * two. Web Push wins wherever it exists AND can actually be asked for — which is
 * what `permissionPlan` decides, and the reason the install flag is back in the
 * signature: Safari on iPadOS 16.4+ exposes `PushManager` inside an ordinary tab,
 * where `Notification.requestPermission()` can never be granted. Reading that as
 * «push» left an iPad with no channel and no button at all — the exact iPad that
 * reported it (2026-01-01). An iPhone is therefore NEVER channel-less: a tab it
 * cannot be notified in gets the keeper.
 */
export function keeperPlan(opts: {
  isIos: boolean;
  installed: boolean;
  supported: boolean;
  /** The guest pressed «Block» (or the OS did): push can never arrive here again. */
  pushBlocked?: boolean;
}): GuestReach {
  // A blocked notification prompt is not the end of the road. On Android Chrome
  // — and any desktop browser — the keeper (an audible tab) still works, and it
  // is the only channel left once notifications are denied for good. Chrome
  // exempts audible tabs from timer throttling, which is the same property the
  // iOS tab relies on. Before this, a guest who blocked notifications on
  // Android was simply unreachable (estikana: ~20% of the poll traffic is
  // Android, and the banner asked them for a push they had already refused).
  if (opts.pushBlocked) return 'keeper';
  if (permissionPlan(opts).action === 'ask') return 'push';
  return opts.isIos ? 'keeper' : 'none';
}

/** Retry cadence for an audio element something else has paused (a video, a call). */
export const KEEPER_RETRY_MS = 2_000;
/** How often the screen re-checks that the poll loop is still alive. */
export const KEEPER_WATCHDOG_MS = 4_000;
/**
 * How late a poll has to be before the watchdog repeats it. The poll plans its
 * own next tick, so anything within its plan plus this slack is on time.
 */
export const KEEPER_STALE_MS = 9_000;
/** A ready order rings until it is claimed, but not forever: the element loops. */
export const RING_MAX_MS = 10_000;
/** Silence between repeated rings while the order still waits at the counter. */
export const RING_GAP_MS = 12_000;
/**
 * How long one ready order keeps ringing before the pager gives up. A guest who
 * stepped outside still hears it; a forgotten order is not a ringing phone all
 * evening.
 */
export const RING_WINDOW_MS = 5 * 60_000;

/**
 * How long from now until the next ring while the order is still `ready`, or
 * `null` once the window is over. One ring lasts RING_MAX_MS and the silence
 * between two rings is RING_GAP_MS: 10 s on, 12 s off, for five minutes
 * (measured 2027-01-01: estikana hands a ready order over in 15–115 s, so a
 * single 10 s ring is easy to miss and a ring that never ends is a complaint
 * of its own).
 */
export function nextRingIn(elapsedMs: number): number | null {
  if (elapsedMs >= RING_WINDOW_MS) return null;
  return RING_MAX_MS + RING_GAP_MS;
}

/**
 * `true` when the poll loop has gone quiet past its own next tick — a frozen
 * page that would otherwise show «قيد التحضير» for the rest of the evening.
 * No token means no order, and no order means nothing to poll for.
 */
export function keeperWatchdogDue(
  lastPollAt: number,
  plannedDelayMs: number,
  now: number,
  hasToken: boolean
): boolean {
  if (!hasToken || lastPollAt <= 0) return false;
  return now - lastPollAt > plannedDelayMs + KEEPER_STALE_MS;
}

/** The ring stops on the claim, and on nothing else but its own ceiling. */
export function shouldStopRinging(opts: {
  elapsedMs: number;
  claimed: boolean;
  maxMs: number;
}): boolean {
  return opts.claimed || opts.elapsedMs >= opts.maxMs;
}

/**
 * What the keeper's duty loop asks every tick: is the ring armed and still
 * silent? `armed` is set from the poll and cleared only when `play()` resolves,
 * so a locked phone that refuses the first attempt is asked again a second
 * later instead of being left in silence — the failure mode a guest reported
 * after the ready flip (2027-01-01).
 */
export function keeperRingDue(opts: {
  armed: boolean;
  mode: '' | 'silent' | 'ring';
  paused: boolean;
}): boolean {
  if (!opts.armed || opts.mode === '') return false;
  return opts.paused;
}

/**
 * What the lock screen says. No emoji — `check-design-gates.mjs` refuses them in
 * `src/`, and a lock-screen title is not the place to make an exception.
 */
export function pagerMediaText(
  phase: PagerPhase,
  orderNumber: number | null,
  storeName: string
): { title: string; artist: string; album: string } {
  const label = orderNumber ? `طلبك رقم ${orderNumber}` : 'طلبك';
  return {
    title: phase === 'ready' ? `${label} جاهز` : `${label} — قيد التجهيز`,
    artist: storeName,
    album: storeName,
  };
}
