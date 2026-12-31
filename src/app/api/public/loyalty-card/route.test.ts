import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * The card's balance is the sum of the WHOLE ledger. The route used to read ONE
 * page (limit 100) and sum it, so a regular customer with more history than that
 * saw a short balance. These tests page the fake ledger so the regression is real:
 * 1250 events ⇒ balance 1250, recent = newest 10.
 */

const TOKEN = 'a'.repeat(64);

// 1250 newest-first events: one stamp each, the newest at index 0 — more than
// one page, so the paging loop is exercised too.
const LEDGER = Array.from({ length: 1250 }, (_, i) => ({
  kind: 'earn',
  stamps: 1,
  created_at: new Date(Date.UTC(2026, 11, 31, 12, 0, 0) - i * 60_000).toISOString(),
}));

let eventsQueryCount = 0;

vi.mock('server-only', () => ({}));

vi.mock('@/lib/rate-limit', () => ({
  rateLimit: async () => ({ allowed: true, remaining: 10, resetIn: 60_000 }),
  createRateLimitResponse: () => ({ error: 'too many', status: 429 }),
}));

vi.mock('@/lib/ip', () => ({ getClientIp: () => '1.2.3.4' }));

function builder(table: string) {
  const result = (): { data: unknown; error: null } => {
    if (table === 'projects') return { data: { id: 'p1' }, error: null };
    if (table === 'customers') return { data: { id: 'c1', name: 'أبو محمد' }, error: null };
    return { data: null, error: null };
  };
  const state: { from: number; to: number } = { from: 0, to: 999 };
  const api: Record<string, unknown> = {
    select: () => api,
    eq: () => api,
    order: () => api,
    range: (from: number, to: number) => {
      state.from = from;
      state.to = to;
      return api;
    },
    limit: (n: number) => {
      state.to = state.from + n - 1;
      return api;
    },
    maybeSingle: () => Promise.resolve(result()),
    then: (resolve: (value: unknown) => unknown, reject?: (e: unknown) => unknown) => {
      if (table !== 'loyalty_events') return Promise.resolve(result()).then(resolve, reject);
      eventsQueryCount += 1;
      // PostgREST caps a page at 1000 rows; the route asks for 1000.
      return Promise.resolve({ data: LEDGER.slice(state.from, state.to + 1), error: null }).then(
        resolve,
        reject
      );
    },
  };
  return api;
}

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: () => builder(table),
    }),
  }),
}));

import { GET } from './route';

describe('GET /api/public/loyalty-card', () => {
  it('sums the whole ledger and returns the newest 10 events', async () => {
    eventsQueryCount = 0;
    const request = new NextRequest(
      `https://dokanstore.xyz/api/public/loyalty-card?projectSlug=dokan&token=${TOKEN}`
    );
    const response = await GET(request);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      name: string | null;
      balance: number;
      recent: { kind: string; stamps: number; created_at: string }[];
    };
    expect(body.balance).toBe(1250);
    expect(body.recent).toHaveLength(10);
    expect(body.recent[0].created_at).toBe(LEDGER[0].created_at);
    expect(eventsQueryCount).toBe(2);
  });

  it('rejects a token that is not 64 hex characters', async () => {
    const request = new NextRequest(
      `https://dokanstore.xyz/api/public/loyalty-card?projectSlug=dokan&token=abc`
    );
    const response = await GET(request);
    expect(response.status).toBe(400);
  });
});
