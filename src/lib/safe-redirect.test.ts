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

  it('rejects empty and whitespace', () => {
    expect(safeNextPath(null)).toBeNull();
    expect(safeNextPath(undefined)).toBeNull();
    expect(safeNextPath('')).toBeNull();
    expect(safeNextPath('   ')).toBeNull();
  });
});
