import { afterEach, describe, expect, it } from 'vitest';
import { assertWritableDatabase, isLocalDatabase, resolveBaseUrl } from '../../e2e/target';

/**
 * The guard is the fix, so it gets a test. The bug this prevents is not
 * theoretical: a plain `npm run test:e2e` posted real orders to production for
 * weeks because the config's guard and the specs' default were two different
 * values. If someone deletes these checks to "make e2e run", this file fails.
 *
 * It lives under src/ because Playwright claims every `*.test.ts` under e2e/ as
 * a spec, and this one is a vitest unit test of a pure resolver.
 */
const ENV_KEYS = ['E2E_BASE_URL', 'E2E_ALLOW_PROD', 'E2E_ALLOW_PROD_DB'] as const;
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe('resolveBaseUrl', () => {
  it('defaults to a local build, never production', () => {
    delete process.env.E2E_BASE_URL;
    expect(resolveBaseUrl()).toBe('http://localhost:3000');
  });

  it('keeps an explicit local target and drops the trailing slash', () => {
    process.env.E2E_BASE_URL = 'http://localhost:4321/';
    expect(resolveBaseUrl()).toBe('http://localhost:4321');
  });

  it('refuses production unless the run opts in', () => {
    process.env.E2E_BASE_URL = 'https://dokanstore.xyz';
    delete process.env.E2E_ALLOW_PROD;
    expect(() => resolveBaseUrl()).toThrow(/production/i);
  });

  it('allows production when E2E_ALLOW_PROD=1', () => {
    process.env.E2E_BASE_URL = 'https://dokanstore.xyz';
    process.env.E2E_ALLOW_PROD = '1';
    expect(resolveBaseUrl()).toBe('https://dokanstore.xyz');
  });

  it('rejects a malformed URL instead of silently defaulting', () => {
    process.env.E2E_BASE_URL = 'dokanstore.xyz';
    expect(() => resolveBaseUrl()).toThrow(/not a valid URL/i);
  });
});

describe('assertWritableDatabase', () => {
  it('treats a local Supabase as writable', () => {
    delete process.env.E2E_ALLOW_PROD;
    delete process.env.E2E_ALLOW_PROD_DB;
    for (const url of ['http://localhost:54321', 'http://127.0.0.1:54321', 'http://[::1]:54321']) {
      expect(isLocalDatabase(url)).toBe(true);
      expect(() => assertWritableDatabase(url)).not.toThrow();
    }
  });

  it('lets the CI placeholder through (modules must load to list specs)', () => {
    expect(() => assertWritableDatabase('https://ci-supabase.invalid')).not.toThrow();
  });

  it('refuses a remote database by default', () => {
    delete process.env.E2E_ALLOW_PROD;
    delete process.env.E2E_ALLOW_PROD_DB;
    expect(() => assertWritableDatabase('https://abcdefghijklmnop.supabase.co')).toThrow(
      /REMOTE database/i
    );
  });

  it('accepts a remote database with an explicit opt-in', () => {
    process.env.E2E_ALLOW_PROD_DB = '1';
    expect(() => assertWritableDatabase('https://abcdefghijklmnop.supabase.co')).not.toThrow();
  });
});
