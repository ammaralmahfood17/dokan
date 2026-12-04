import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * The mocks below mirror the REAL query shapes the route uses
 * (`select(...).eq(...).maybeSingle()`, `upsert(row, { onConflict })`).
 * An earlier draft of this feature mocked a chain the route never executed, so
 * every test passed while the real query was untested — those mocks are the bug
 * this file exists to prevent.
 */
type Row = Record<string, unknown>;

const state: {
  order: Row | null;
  project: Row | null;
  upserts: Row[];
  upsertOptions: unknown[];
  orderSelect: string | null;
} = { order: null, project: null, upserts: [], upsertOptions: [], orderSelect: null };

vi.mock('@/lib/rate-limit', () => ({
  rateLimit: async () => ({ allowed: true, remaining: 100, resetIn: 60_000 }),
  createRateLimitResponse: () => ({ error: 'too many', status: 429 }),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from(table: string) {
      if (table === 'orders') {
        return {
          select: (columns: string) => {
            state.orderSelect = columns;
            return {
              eq: () => ({ maybeSingle: async () => ({ data: state.order, error: null }) }),
            };
          },
        };
      }
      if (table === 'projects') {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: state.project, error: null }) }),
          }),
        };
      }
      if (table === 'guest_push_subscriptions') {
        return {
          upsert: async (row: Row, options: unknown) => {
            state.upserts.push(row);
            state.upsertOptions.push(options);
            return { error: null };
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  }),
}));

import { POST } from './route';

const ORDER_ID = '3f1a2b3c-4d5e-6f70-8192-a3b4c5d6e7f8';
const PROJECT_ID = '11111111-2222-3333-4444-555555555555';

const body = (over: Row = {}) =>
  JSON.stringify({
    orderId: ORDER_ID,
    subscription: {
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
      keys: { p256dh: 'B'.repeat(80), auth: 'a'.repeat(20) },
    },
    ...over,
  });

const req = (bodyText: string) =>
  new NextRequest('https://dokanstore.xyz/api/public/push/subscribe', {
    method: 'POST',
    body: bodyText,
    headers: { 'content-type': 'application/json' },
  });

beforeEach(() => {
  state.order = {
    id: ORDER_ID,
    project_id: PROJECT_ID,
    created_at: new Date().toISOString(),
    status: 'preparing',
  };
  state.project = { is_active: true };
  state.upserts = [];
  state.upsertOptions = [];
  state.orderSelect = null;
});

describe('POST /api/public/push/subscribe', () => {
  it('rejects a body that is not a JSON object instead of throwing a 500', async () => {
    expect((await POST(req('null'))).status).toBe(400);
    expect((await POST(req('not json'))).status).toBe(400);
    expect((await POST(req('[]'))).status).toBe(400);
  });

  it('rejects a non-uuid order id before it reaches a uuid column', async () => {
    expect((await POST(req(body({ orderId: 'x' })))).status).toBe(400);
  });

  it('rejects missing push keys', async () => {
    const res = await POST(
      req(body({ subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/a', keys: {} } }))
    );
    expect(res.status).toBe(400);
  });

  it('rejects an endpoint that is not a real push service', async () => {
    const res = await POST(
      req(
        body({
          subscription: {
            endpoint: 'http://169.254.169.254/latest/meta-data',
            keys: { p256dh: 'B', auth: 'a' },
          },
        })
      )
    );
    expect(res.status).toBe(400);
    expect(state.upserts).toHaveLength(0);
  });

  it('answers one 404 for an unknown order', async () => {
    state.order = null;
    expect((await POST(req(body()))).status).toBe(404);
  });

  it('refuses a finished order — a delivered order has nothing left to announce', async () => {
    state.order = { ...state.order, status: 'delivered' };
    expect((await POST(req(body()))).status).toBe(404);
    state.order = { ...state.order, status: 'cancelled' };
    expect((await POST(req(body()))).status).toBe(404);
  });

  it('refuses an order older than the 12h window', async () => {
    state.order = {
      ...state.order,
      created_at: new Date(Date.now() - 13 * 60 * 60 * 1000).toISOString(),
    };
    expect((await POST(req(body()))).status).toBe(404);
  });

  it('refuses when the store is archived', async () => {
    state.project = { is_active: false };
    expect((await POST(req(body()))).status).toBe(404);
  });

  it('stores the subscription against the ORDER’s project, not a caller-supplied one', async () => {
    const res = await POST(req(body()));
    expect(res.status).toBe(204);
    expect(state.upserts).toHaveLength(1);
    expect(state.upserts[0]).toMatchObject({
      project_id: PROJECT_ID,
      order_id: ORDER_ID,
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
    });
    expect(state.upsertOptions[0]).toEqual({ onConflict: 'endpoint' });
  });

  it('ignores a projectSlug smuggled into the body and uses the order row', async () => {
    await POST(req(body({ projectSlug: 'someone-else', projectId: 'x' })));
    expect(state.upserts[0].project_id).toBe(PROJECT_ID);
  });
});
