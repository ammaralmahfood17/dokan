import { afterEach, describe, expect, it, vi } from 'vitest';
import { newClientRequestId } from './utils';

/**
 * /api/pos/order validates the idempotency key with a strict uuid regex. The old
 * `Date.now()-random` fallback failed that regex, so every sale from a browser
 * without crypto.randomUUID (Safari < 15.4) was answered 400 — the register
 * simply could not sell.
 */
const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('newClientRequestId', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns a valid v4 uuid', () => {
    expect(newClientRequestId()).toMatch(V4);
  });

  it('builds a valid v4 uuid when crypto.randomUUID is missing', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (arr: Uint8Array) => {
        for (let i = 0; i < arr.length; i += 1) arr[i] = (i * 37) % 256;
        return arr;
      },
    });
    expect(newClientRequestId()).toMatch(V4);
  });

  it('never repeats two ids in a row', () => {
    expect(newClientRequestId()).not.toBe(newClientRequestId());
  });
});
