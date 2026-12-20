import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

/**
 * The slug→id cache sits on the public polling routes (order-status every 2.5s).
 * Two things must hold: a repeat call inside the TTL must not touch the database,
 * and a different slug must never reuse another tenant's id.
 */
let lastSlug = '';

function fakeAdmin(rows: Record<string, string | null>) {
  const maybeSingle = vi.fn(async () => ({
    data: rows[lastSlug] ? { id: rows[lastSlug] } : null,
  }));
  const eq = vi.fn((_col: string, value: string) => {
    lastSlug = value;
    return { maybeSingle };
  });
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  return { from, select, eq, maybeSingle };
}

async function load() {
  vi.resetModules();
  return (await import('./public-project-id')).publicProjectId;
}

describe('publicProjectId', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    lastSlug = '';
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads once per slug inside the TTL', async () => {
    const publicProjectId = await load();
    const admin = fakeAdmin({ estikana: 'p-1' });
    expect(await publicProjectId(admin as never, 'estikana')).toBe('p-1');
    expect(await publicProjectId(admin as never, 'estikana')).toBe('p-1');
    expect(admin.from).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(61_000);
    expect(await publicProjectId(admin as never, 'estikana')).toBe('p-1');
    expect(admin.from).toHaveBeenCalledTimes(2);
  });

  it('keeps tenants apart and remembers a missing slug', async () => {
    const publicProjectId = await load();
    const admin = fakeAdmin({ estikana: 'p-1', demo: 'p-2' });
    expect(await publicProjectId(admin as never, 'estikana')).toBe('p-1');
    expect(await publicProjectId(admin as never, 'demo')).toBe('p-2');
    expect(await publicProjectId(admin as never, 'nope')).toBeNull();
    expect(await publicProjectId(admin as never, 'nope')).toBeNull();
    expect(admin.from).toHaveBeenCalledTimes(3);
  });
});
