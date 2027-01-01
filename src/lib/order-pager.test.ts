import { describe, expect, it } from 'vitest';
import {
  keeperPlan,
  keeperPollDelayMs,
  keeperRingDue,
  keeperWatchdogDue,
  nextPollPlan,
  nextRingIn,
  pagerMediaText,
  pagerPhase,
  pagerStepIndex,
  permissionPlan,
  POLL_BACKOFF_MAX_MS,
  POLL_FAST_MS,
  POLL_SLOW_MS,
  POLL_STEADY_MS,
  RING_GAP_MS,
  RING_MAX_MS,
  RING_WINDOW_MS,
  ringPattern,
  shouldAlert,
  shouldStopRinging,
  urlBase64ToUint8Array,
} from './order-pager';

describe('pagerPhase', () => {
  it('maps every order status to a phase', () => {
    expect(pagerPhase('pending')).toBe('waiting');
    expect(pagerPhase('preparing')).toBe('preparing');
    expect(pagerPhase('ready')).toBe('ready');
    expect(pagerPhase('delivered')).toBe('done');
    expect(pagerPhase('cancelled')).toBe('cancelled');
  });
});

describe('pagerStepIndex', () => {
  it('lights the first step while waiting, the third once ready, the fourth when delivered', () => {
    expect(pagerStepIndex('waiting')).toBe(0);
    expect(pagerStepIndex('preparing')).toBe(1);
    expect(pagerStepIndex('ready')).toBe(2);
    expect(pagerStepIndex('done')).toBe(3);
  });

  it('has no step for a cancelled order', () => {
    expect(pagerStepIndex('cancelled')).toBe(-1);
  });
});

describe('nextPollPlan', () => {
  it('polls fast for the first 48 attempts', () => {
    expect(nextPollPlan(0, 0, 0).delayMs).toBe(POLL_FAST_MS);
    expect(nextPollPlan(47, 120_000, 0).delayMs).toBe(POLL_FAST_MS);
  });

  it('drops to the steady cadence after the fast window', () => {
    expect(nextPollPlan(48, 130_000, 0).delayMs).toBe(POLL_STEADY_MS);
  });

  it('drops to the slow cadence after half an hour', () => {
    expect(nextPollPlan(300, 31 * 60_000, 0).delayMs).toBe(POLL_SLOW_MS);
  });

  it('never stops — there is no terminal state, however long the wait', () => {
    const plan = nextPollPlan(10_000, 6 * 60 * 60_000, 0);
    expect(plan.delayMs).toBeGreaterThan(0);
  });

  it('backs off on consecutive failures and caps at a minute', () => {
    expect(nextPollPlan(0, 0, 1).delayMs).toBe(POLL_FAST_MS * 2);
    expect(nextPollPlan(0, 0, 3).delayMs).toBe(POLL_FAST_MS * 8);
    expect(nextPollPlan(0, 0, 99).delayMs).toBe(POLL_BACKOFF_MAX_MS);
  });

  it('ignores a negative failure count instead of producing a negative delay', () => {
    expect(nextPollPlan(0, 0, -3).delayMs).toBe(POLL_FAST_MS);
  });
});

describe('shouldAlert', () => {
  it('rings on the transition into ready', () => {
    expect(shouldAlert('preparing', 'ready', false)).toBe(true);
    expect(shouldAlert(null, 'ready', false)).toBe(true);
  });

  it('does not ring twice for the same order', () => {
    expect(shouldAlert('preparing', 'ready', true)).toBe(false);
    expect(shouldAlert('ready', 'ready', false)).toBe(false);
  });

  it('does not ring for any other phase', () => {
    expect(shouldAlert('preparing', 'done', false)).toBe(false);
    expect(shouldAlert('waiting', 'cancelled', false)).toBe(false);
  });
});

describe('permissionPlan', () => {
  it('never asks from a Safari tab on iOS, and never asks the guest to install', () => {
    expect(permissionPlan({ isIos: true, installed: false, supported: true })).toEqual({
      action: 'unsupported',
    });
  });

  it('asks on an installed iOS app', () => {
    expect(permissionPlan({ isIos: true, installed: true, supported: true })).toEqual({
      action: 'ask',
    });
  });

  it('asks on Android and desktop', () => {
    expect(permissionPlan({ isIos: false, installed: false, supported: true })).toEqual({
      action: 'ask',
    });
  });

  it('hides the whole banner where push does not exist', () => {
    expect(permissionPlan({ isIos: false, installed: false, supported: false })).toEqual({
      action: 'unsupported',
    });
  });
});

describe('urlBase64ToUint8Array', () => {
  it('decodes a url-safe key with padding removed', () => {
    // "hi" base64url without padding
    expect([...urlBase64ToUint8Array('aGk')]).toEqual([104, 105]);
  });

  it('accepts + and / that a non-url-safe base64 string carries', () => {
    expect([...urlBase64ToUint8Array('aGk=')]).toEqual([104, 105]);
  });
});

describe('ringPattern', () => {
  it('returns a non-empty vibrate pattern', () => {
    expect(ringPattern().length).toBeGreaterThan(0);
    expect(ringPattern().every((ms) => ms > 0)).toBe(true);
  });
});

describe('keeperPlan', () => {
  it('uses the keeper on an iPhone Safari tab, where push does not exist', () => {
    expect(keeperPlan({ isIos: true, installed: false, supported: false })).toBe('keeper');
  });

  it('prefers push wherever push exists AND can be asked for', () => {
    expect(keeperPlan({ isIos: true, installed: true, supported: true })).toBe('push');
    expect(keeperPlan({ isIos: false, installed: false, supported: true })).toBe('push');
  });

  it('has no channel when the browser supports neither', () => {
    expect(keeperPlan({ isIos: false, installed: false, supported: false })).toBe('none');
  });

  it('gives an iPad in a tab the keeper — PushManager there is a trap', () => {
    // iPadOS 16.4+ exposes `PushManager` inside Safari (an ordinary tab, not the
    // Home Screen), while `Notification.requestPermission()` can never be granted
    // there. Reading that as push offered the guest a button that does nothing and
    // no keeper at all — the door the iPad mini test walked into (2027-01-01).
    expect(keeperPlan({ isIos: true, installed: false, supported: true })).toBe('keeper');
  });

  it('never leaves an iPhone with no channel at all', () => {
    // The defect this whole file exists to kill: «push is not supported here»
    // being read as «the guest cannot be reached». On an iPhone there is always
    // the keeper, whatever the push support says.
    for (const supported of [false, true]) {
      for (const installed of [false, true]) {
        expect(keeperPlan({ isIos: true, installed, supported })).not.toBe('none');
      }
    }
  });

  it('gives an Android guest who blocked notifications the keeper', () => {
    // «Block» is final — there is no prompt left to give. Before this the guest
    // was simply unreachable on Android: push was the plan and the plan had died.
    expect(
      keeperPlan({ isIos: false, installed: false, supported: true, pushBlocked: true })
    ).toBe('keeper');
  });

  it('agrees with permissionPlan about which platform asks for push', () => {
    // «push» must mean «we may ask for push here», or the banner offers a channel
    // the browser will refuse — the two functions are one decision, kept apart
    // only because one speaks of prompts and the other of reach.
    for (const isIos of [false, true]) {
      for (const installed of [false, true]) {
        for (const supported of [false, true]) {
          const c = { isIos, installed, supported };
          expect(keeperPlan(c) === 'push').toBe(permissionPlan(c).action === 'ask');
        }
      }
    }
  });
});

describe('keeperWatchdogDue', () => {
  it('leaves an on-time poll alone', () => {
    expect(keeperWatchdogDue(1_000, 10_000, 10_800, true)).toBe(false);
  });

  it('repeats a poll that is late past its own tick plus slack', () => {
    expect(keeperWatchdogDue(1_000, 10_000, 20_001, true)).toBe(true);
  });

  it('never fires without a token, or before a first poll', () => {
    expect(keeperWatchdogDue(1_000, 10_000, 99_999, false)).toBe(false);
    expect(keeperWatchdogDue(0, 2_500, 99_999, true)).toBe(false);
  });
});

describe('shouldStopRinging', () => {
  it('keeps ringing an unclaimed order inside the ceiling', () => {
    expect(shouldStopRinging({ elapsedMs: 2_000, claimed: false, maxMs: 60_000 })).toBe(false);
  });

  it('stops the moment the guest claims it', () => {
    expect(shouldStopRinging({ elapsedMs: 2_000, claimed: true, maxMs: 60_000 })).toBe(true);
  });

  it('stops at the ceiling even if nobody claims it', () => {
    expect(shouldStopRinging({ elapsedMs: 60_000, claimed: false, maxMs: 60_000 })).toBe(true);
  });
});

describe('keeperRingDue', () => {
  it('asks again while the ring is armed and the element is silent', () => {
    // The locked-phone case: the swap happened, play() was refused, and the sound
    // must be attempted again rather than left as silence.
    expect(keeperRingDue({ armed: true, mode: 'ring', paused: true })).toBe(true);
    expect(keeperRingDue({ armed: true, mode: 'silent', paused: true })).toBe(true);
  });

  it('leaves a ring that is already playing alone', () => {
    expect(keeperRingDue({ armed: true, mode: 'ring', paused: false })).toBe(false);
  });

  it('never rings without an armed order or a live keeper', () => {
    expect(keeperRingDue({ armed: false, mode: 'ring', paused: true })).toBe(false);
    expect(keeperRingDue({ armed: true, mode: '', paused: true })).toBe(false);
  });
});

describe('keeperPollDelayMs', () => {
  it('asks every 5 s while hidden — the reason the keeper exists', () => {
    expect(keeperPollDelayMs(true, 100, 2 * 60_000, 0)).toBe(5_000);
  });

  it('follows the normal plan while visible', () => {
    expect(keeperPollDelayMs(false, 0, 0, 0)).toBe(2_500);
    expect(keeperPollDelayMs(false, 100, 2 * 60_000, 0)).toBe(10_000);
  });
});

describe('pagerMediaText', () => {
  it('names the order and its state on the lock screen', () => {
    expect(pagerMediaText('waiting', 13, 'استكانة').title).toBe('طلبك رقم 13 — قيد التجهيز');
    expect(pagerMediaText('ready', 13, 'استكانة').title).toBe('طلبك رقم 13 جاهز');
    expect(pagerMediaText('ready', 13, 'استكانة').artist).toBe('استكانة');
  });

  it('says «طلبك» while the number is still unknown', () => {
    expect(pagerMediaText('waiting', null, 'استكانة').title).toBe('طلبك — قيد التجهيز');
  });

  it('carries no emoji and no Arabic-Indic digits (design gates and i18n)', () => {
    const text = pagerMediaText('ready', 13, 'استكانة');
    const all = `${text.title}${text.artist}${text.album}`;
    expect(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(all)).toBe(false);
    expect(/[\u{0660}-\u{0669}]/u.test(all)).toBe(false);
  });
});

describe('nextRingIn', () => {
  it('rings again after one ring plus the gap while the order is ready', () => {
    expect(nextRingIn(0)).toBe(RING_MAX_MS + RING_GAP_MS);
    expect(nextRingIn(RING_WINDOW_MS - 1)).toBe(RING_MAX_MS + RING_GAP_MS);
  });

  it('gives up once the window is over — a forgotten order must not ring all evening', () => {
    expect(nextRingIn(RING_WINDOW_MS)).toBeNull();
    expect(nextRingIn(RING_WINDOW_MS + 60_000)).toBeNull();
  });
});
