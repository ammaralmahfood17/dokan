import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * The customer's order screen now answers three questions with ONE poll:
 * «باقي كم؟» (queue-aware, not a flat median), «شنو طلبت؟» and «كم حسابي؟».
 * The maths live in src/lib/wait-estimate.test.ts; this file proves the ROUTE
 * actually feeds them the live queue and ships the lines back — the part that
 * type-checks happily while returning `null` to every customer.
 */

const PROJECT_ID = '9520304f-6489-4301-bd97-a5fa708246b2';
const ORDER_ID = '2b1a4a9e-6f3c-4e2b-9d10-7c8f1e2d3a4b';

const NOW = Date.now();
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

// Base prep history: six orders that took 6..11 minutes to reach «جاهز».
const PREP_ORDER_IDS = ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'];

const ORDER = {
  status: 'pending',
  created_at: minutesAgo(5),
  cancel_reason: null,
  order_number: 42,
  total_amount: 3.5,
};

const OPEN_ORDERS = [{ created_at: minutesAgo(20) }, { created_at: minutesAgo(10) }];

vi.mock('server-only', () => ({}));

vi.mock('@/lib/rate-limit', () => ({
  rateLimit: async () => ({ allowed: true, remaining: 10, resetIn: 60_000 }),
  createRateLimitResponse: () => ({ error: 'too many', status: 429 }),
}));

vi.mock('@/lib/public-project-id', () => ({
  publicProjectId: async () => '9520304f-6489-4301-bd97-a5fa708246b2',
}));

/**
 * A minimal PostgREST-shaped chain: select → filters → (await | limit | maybeSingle).
 * The route's queries are told apart by table + selected columns, which is exactly
 * how they differ.
 */
function builder(table: string, select: string) {
  const result = (): { data: unknown; error: null; count?: number } => {
    if (table === 'orders' && select.startsWith('status')) return { data: ORDER, error: null };
    if (table === 'orders' && select === 'created_at') return { data: OPEN_ORDERS, error: null };
    if (table === 'orders' && select === 'id, created_at') {
      return {
        data: PREP_ORDER_IDS.map((id, index) => ({
          id,
          created_at: new Date(NOW - 60 * 60_000 - index * 60_000).toISOString(),
        })),
        error: null,
      };
    }
    if (table === 'order_audit_logs' && select === 'id') {
      return { data: null, error: null, count: 4 };
    }
    if (table === 'order_audit_logs') {
      return {
        data: PREP_ORDER_IDS.map((id, index) => ({
          order_id: id,
          // 6..11 minutes after the matching order was created.
          created_at: new Date(NOW - 60 * 60_000 - index * 60_000 + (6 + index) * 60_000).toISOString(),
        })),
        error: null,
      };
    }
    if (table === 'order_items') {
      return {
        data: [
          { product_name: 'كابتشينو', quantity: 2 },
          { product_name: 'كرواسون', quantity: 1 },
        ],
        error: null,
      };
    }
    return { data: null, error: null };
  };

  const api: Record<string, unknown> = {
    select: () => api,
    eq: () => api,
    in: () => api,
    gte: () => api,
    order: () => api,
    limit: () => Promise.resolve(result()),
    maybeSingle: () => Promise.resolve(result()),
    then: (resolve: (value: unknown) => unknown, reject?: (e: unknown) => unknown) =>
      Promise.resolve(result()).then(resolve, reject),
  };
  return api;
}

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: (select: string) => builder(table, select),
    }),
  }),
}));

import { GET } from './route';

describe('GET /api/public/order-status', () => {
  it('returns the queue-aware wait, the lines and the total', async () => {
    const request = new NextRequest(
      `https://dokanstore.xyz/api/public/order-status?orderId=${ORDER_ID}&projectSlug=estikana`
    );
    const response = await GET(request);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      status: string;
      orderNumber: number;
      etaMinutes: number | null;
      busy: boolean;
      elapsedMinutes: number;
      items: { name: string; quantity: number }[];
      total: number;
    };

    expect(body.status).toBe('pending');
    expect(body.orderNumber).toBe(42);
    // base 9 min (median of 6..11) + 2 ahead at 4 served/30min (=7.5 min each) = 24
    expect(body.etaMinutes).toBe(24);
    expect(body.busy).toBe(true);
    expect(body.elapsedMinutes).toBeGreaterThan(4);
    expect(body.items).toEqual([
      { name: 'كابتشينو', quantity: 2 },
      { name: 'كرواسون', quantity: 1 },
    ]);
    expect(body.total).toBe(3.5);
  });

  it('still answers 400 for a malformed order id, before touching the database', async () => {
    const request = new NextRequest(
      'https://dokanstore.xyz/api/public/order-status?orderId=not-a-uuid&projectSlug=estikana'
    );
    const response = await GET(request);
    expect(response.status).toBe(400);
  });
});
