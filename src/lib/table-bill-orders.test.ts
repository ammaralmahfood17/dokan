import { describe, expect, it } from 'vitest';
import { pickBillSession, sessionOrderBounds } from './table-bill-orders';

const session = (opened_at: string, closed_at: string | null = null) => ({ opened_at, closed_at });

describe('pickBillSession', () => {
  it('picks the sitting that was open when the bill was requested', () => {
    const open = session('2026-12-29T18:57:00Z', '2026-12-29T21:05:00Z');
    const picked = pickBillSession([open], '2026-12-29T21:04:03Z');
    expect(picked).toBe(open);
  });

  it('still picks a CLOSED sitting for a request made before it closed', () => {
    // The table was released at 21:05; the guest reloads at 21:30 and polls the
    // same request id. The answer must be the settled sitting, not the table's
    // whole history and not "no session".
    const closed = session('2026-12-29T18:57:00Z', '2026-12-29T21:05:00Z');
    const later = session('2026-12-29T22:10:00Z', null);
    expect(pickBillSession([later, closed], '2026-12-29T21:04:03Z')).toBe(closed);
  });

  it('never returns a sitting that opened after the request (a new guest)', () => {
    const nextGuest = session('2026-12-29T22:10:00Z', null);
    expect(pickBillSession([nextGuest], '2026-12-29T21:04:03Z')).toBeNull();
  });

  it('returns null when the request falls in the gap between sittings', () => {
    const earlier = session('2026-12-29T17:24:00Z', '2026-12-29T18:02:00Z');
    const later = session('2026-12-29T18:57:00Z', null);
    expect(pickBillSession([later, earlier], '2026-12-29T18:30:00Z')).toBeNull();
  });

  it('returns null for a request before any sitting and for unusable input', () => {
    expect(pickBillSession([session('2026-12-29T18:57:00Z')], '2026-12-29T18:00:00Z')).toBeNull();
    expect(pickBillSession(null, '2026-12-29T18:00:00Z')).toBeNull();
    expect(pickBillSession([session('2026-12-29T18:57:00Z')], 'not-a-date')).toBeNull();
    expect(
      pickBillSession([{ opened_at: 'nope', closed_at: null }], '2026-12-29T18:00:00Z')
    ).toBeNull();
  });

  it('uses the closest opened_at when two sessions somehow qualify', () => {
    const older = session('2026-12-29T10:00:00Z', null);
    const newer = session('2026-12-29T18:00:00Z', null);
    expect(pickBillSession([older, newer], '2026-12-29T19:00:00Z')).toBe(newer);
  });
});

describe('sessionOrderBounds', () => {
  it('bounds an open sitting with no upper limit', () => {
    expect(sessionOrderBounds(session('2026-12-29T18:57:00Z'))).toEqual({
      from: '2026-12-29T18:57:00Z',
      to: null,
    });
  });

  it('bounds a closed sitting with its close stamp', () => {
    expect(sessionOrderBounds(session('2026-12-29T18:57:00Z', '2026-12-29T21:05:00Z'))).toEqual({
      from: '2026-12-29T18:57:00Z',
      to: '2026-12-29T21:05:00Z',
    });
  });
});
