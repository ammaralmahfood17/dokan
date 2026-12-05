import { describe, expect, it } from 'vitest';
import { safeNextPath } from './safe-redirect';

/**
 * `?next=` on /login is attacker-controllable: a phisher sends a merchant to
 * /login?next=https://evil.example, the merchant signs in on the REAL domain, and the
 * app then navigates them off-site while the address bar change looks like part of the
 * flow. Only same-origin absolute paths may be honoured.
 */
describe('safeNextPath', () => {
  it('keeps an in-app path', () => {
    expect(safeNextPath('/dashboard')).toBe('/dashboard');
    expect(safeNextPath('/dashboard/orders?tab=open')).toBe('/dashboard/orders?tab=open');
  });

  it('rejects absolute URLs', () => {
    expect(safeNextPath('https://evil.example')).toBeNull();
    expect(safeNextPath('http://evil.example/login')).toBeNull();
    expect(safeNextPath('javascript:alert(1)')).toBeNull();
  });

  it('rejects protocol-relative and backslash tricks', () => {
    expect(safeNextPath('//evil.example')).toBeNull();
    expect(safeNextPath('/\\evil.example')).toBeNull();
    expect(safeNextPath('/\\/evil.example')).toBeNull();
  });

  it('rejects control characters that the URL parser strips into a new host', () => {
    // searchParams.get() has already decoded %09 by the time this runs: the value
    // below is literally "/<tab>/evil.example", which `new URL` resolves to
    // https://evil.example/ once the tab is stripped. Verified against node's URL.
    expect(safeNextPath('/\t/evil.example')).toBeNull();
    expect(safeNextPath('/\n/evil.example')).toBeNull();
    expect(safeNextPath('/\r/evil.example')).toBeNull();
    expect(safeNextPath('/\u0000/evil.example')).toBeNull();
  });

  it('proves safety by resolution: an odd-looking path that stays on the origin passes', () => {
    expect(safeNextPath('/dashboard/%2F%2Fevil.example')).toBe('/dashboard/%2F%2Fevil.example');
  });

  it('rejects empty and whitespace', () => {
    expect(safeNextPath(null)).toBeNull();
    expect(safeNextPath(undefined)).toBeNull();
    expect(safeNextPath('')).toBeNull();
    expect(safeNextPath('   ')).toBeNull();
  });
});
