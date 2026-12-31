import { describe, expect, it } from 'vitest';
import {
  nextPollPlan,
  pagerPhase,
  pagerStepIndex,
  permissionPlan,
  POLL_BACKOFF_MAX_MS,
  POLL_FAST_MS,
  POLL_SLOW_MS,
  POLL_STEADY_MS,
  ringPattern,
  shouldAlert,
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
  it('lights the first step while waiting, the third once ready', () => {
    expect(pagerStepIndex('waiting')).toBe(0);
    expect(pagerStepIndex('preparing')).toBe(1);
    expect(pagerStepIndex('ready')).toBe(2);
    expect(pagerStepIndex('done')).toBe(2);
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
