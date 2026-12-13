import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * The close-day route answers two very different failures the same way unless
 * it is told not to: a missing role (the RPC raises 42501 «not authorized»)
 * and a real fault both used to become a 500 plus a Sentry exception, so three
 * staff taps sat in the error stream looking like a broken end-of-day.
 * These tests pin the split: 403 + «غير مصرح» and NO Sentry event for the role
 * verdict, 500 + one Sentry event for everything else.
 */
const state: {
  rpcError: { code?: string; message?: string } | null;
  captured: unknown[];
} = { rpcError: null, captured: [] };

// `server-only` is a build-time poison pill; the route pulls it in transitively
// through lib/api/handler → supabase/admin, so a node-env test must neutralise it.
vi.mock('server-only', () => ({}));

vi.mock('@sentry/nextjs', () => ({
  captureException: (err: unknown) => {
    state.captured.push(err);
  },
}));

vi.mock('@/lib/rate-limit', () => ({
  rateLimit: async () => ({ allowed: true, remaining: 10, resetIn: 60_000 }),
  createRateLimitResponse: () => ({ error: 'too many', status: 429 }),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getSession: async () => ({ data: { session: { user: { id: USER_ID } } } }),
      getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
    },
    rpc: async () => ({ data: state.rpcError ? null : { closed: 3 }, error: state.rpcError }),
  }),
}));

import { POST } from './route';

const USER_ID = '2b1a4a9e-6f3c-4e2b-9d10-7c8f1e2d3a4b';
const PROJECT_ID = '9520304f-6489-4301-bd97-a5fa708246b2';

const req = () =>
  new NextRequest('https://dokanstore.xyz/api/pos/close-day', {
    method: 'POST',
    body: JSON.stringify({ projectId: PROJECT_ID }),
    headers: { 'content-type': 'application/json' },
  });

beforeEach(() => {
  state.rpcError = null;
  state.captured = [];
});

describe('POST /api/pos/close-day', () => {
  it('closes the day for an owner', async () => {
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect(state.captured).toHaveLength(0);
  });

  it('answers 403 «غير مصرح» — not 500 — when the RPC refuses the role', async () => {
    state.rpcError = { code: '42501', message: 'not authorized' };
    const res = await POST(req());
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'غير مصرح' });
    // A staff member tapping a control is a verdict, not a fault: it must not
    // page anyone through Sentry.
    expect(state.captured).toHaveLength(0);
  });

  it('still answers 500 and reports a real RPC fault', async () => {
    state.rpcError = { code: 'XX000', message: 'connection reset' };
    const res = await POST(req());
    expect(res.status).toBe(500);
    expect(state.captured).toHaveLength(1);
  });
});
