import { beforeEach, describe, expect, it } from 'vitest';
import {
  isSignedTableToken,
  signTableSession,
  verifyTableSession,
} from '@/lib/table-link-token';
import { requireTableToken } from '@/lib/public-write-guard';

/**
 * Storefront table links carry a two-hour signed token instead of the printed QR credential
 * (critique 2027-01-02, F2). These tests pin the three properties the order path relies on:
 * it verifies, it cannot be forged, and it expires.
 */
describe('signed table links', () => {
  beforeEach(() => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key-not-a-real-one';
  });

  it('signs and verifies a table session', () => {
    const token = signTableSession('table-1', 'project-1', 'estikana');
    expect(isSignedTableToken(token)).toBe(true);
    expect(verifyTableSession(token)).toEqual({
      tableId: 'table-1',
      projectId: 'project-1',
      projectSlug: 'estikana',
    });
  });

  it('rejects a tampered payload and a wrong signature', () => {
    const token = signTableSession('table-1', 'project-1', 'estikana');
    const [prefix, payload, sig] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({ t: 'table-2', p: 'project-1', s: 'estikana', e: Date.now() + 60_000 })
    ).toString('base64url');
    expect(verifyTableSession(`${prefix}.${forged}.${sig}`)).toBeNull();
    expect(verifyTableSession(`${prefix}.${payload}.${'x'.repeat(sig.length)}`)).toBeNull();
  });

  it('expires after the two-hour window', () => {
    const token = signTableSession('table-1', 'project-1', 'estikana', 1_000_000);
    expect(verifyTableSession(token, 1_000_000 + 60 * 60 * 1000)).not.toBeNull();
    expect(verifyTableSession(token, 1_000_000 + 2 * 60 * 60 * 1000 + 1)).toBeNull();
  });

  it('leaves the printed QR token path alone', () => {
    expect(verifyTableSession('0123456789abcdef0123456789abcdef')).toBeNull();
  });

  it('passes a signed token through the guard in any case', () => {
    const token = signTableSession('table-1', 'project-1', 'estikana');
    const decision = requireTableToken(token, true);
    expect(decision).toEqual({ ok: true, token });
    expect(requireTableToken('s.', true)).toMatchObject({ ok: false, status: 404 });
  });
});
