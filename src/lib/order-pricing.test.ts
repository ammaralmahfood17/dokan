import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `createSecureOrder` is where a customer's cart becomes money, so its two jobs
 * are pinned here: the total computed on the server (never the client's), and
 * the mapping from every DB rejection to a status the route can return.
 *
 * The Supabase client is a stub: a select chain is thenable and reports back
 * whatever the test queued, and `rpc` is a mock so each failure code
 * (ITEM_UNAVAILABLE, OUT_OF_STOCK, 23505…) can be exercised without a database.
 */

const captureException = vi.fn();
vi.mock('@sentry/nextjs', () => ({ captureException }));

const { createSecureOrder, orderContentSignature } = await import('./order-pricing');

type Row = Record<string, unknown>;

type QueryResult = { data: Row[] | null; error?: unknown };

function chain(result: QueryResult) {
  const q: Record<string, unknown> = {};
  q.select = () => q;
  q.in = () => q;
  q.eq = () => q;
  q.neq = () => q;
  q.gte = () => q;
  q.is = () => q;
  q.limit = () => q;
  q.order = () => q;
  q.then = (resolve: (v: QueryResult) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return q;
}

function makeClient(opts: {
  products?: Row[];
  groups?: Row[];
  orders?: Row[];
  rpc?: Array<{ data: Row | null; error?: { code?: string; message?: string } | null }>;
}) {
  const rpcResults = [...(opts.rpc ?? [{ data: null }])];
  const rpc = vi.fn(async (..._args: unknown[]) => rpcResults.shift() ?? { data: null, error: null });
  const from = vi.fn((table: string) => {
    if (table === 'products') return chain({ data: opts.products ?? [] });
    if (table === 'option_groups') return chain({ data: opts.groups ?? [] });
    if (table === 'orders') return chain({ data: opts.orders ?? [] });
    throw new Error(`unexpected table ${table}`);
  });
  return { client: { from, rpc } as never, rpc };
}

const product = {
  id: 'p1',
  name: 'شاي كرك',
  price: 1.5,
  is_available: true,
  stock: null,
  project_id: 'proj-1',
};

const sizeGroup = {
  id: 'g1',
  product_id: 'p1',
  name: 'الحجم',
  name_en: null,
  min_select: 1,
  max_select: 1,
  sort_order: 0,
  option_choices: [
    { id: 'c1', group_id: 'g1', name: 'كبير', name_en: null, price: 0.25, is_available: true, sort_order: 0 },
    { id: 'c2', group_id: 'g1', name: 'وسط', name_en: null, price: 0, is_available: true, sort_order: 1 },
  ],
};

const orderRow = {
  id: 'ord-1',
  status: 'pending',
  total_amount: 1.75,
  order_number: 12,
  replayed: false,
};

const baseParams = {
  projectId: 'proj-1',
  currency: 'BHD',
  tableId: null,
  type: 'dinein' as const,
  items: [{ productId: 'p1', quantity: 1, optionIds: ['c1'] }],
};

describe('createSecureOrder — input guards', () => {
  it('rejects an empty cart with 400', async () => {
    const { client } = makeClient({ products: [product], groups: [sizeGroup] });
    const res = await createSecureOrder(client, { ...baseParams, items: [] });
    expect(res).toMatchObject({ ok: false, status: 400 });
  });

  it('rejects more than 50 lines with 400', async () => {
    const { client } = makeClient({ products: [product], groups: [sizeGroup] });
    const items = Array.from({ length: 51 }, () => ({ productId: 'p1', quantity: 1, optionIds: ['c1'] }));
    const res = await createSecureOrder(client, { ...baseParams, items });
    expect(res).toMatchObject({ ok: false, status: 400 });
  });

  it('rejects order notes over 500 chars, but not a non-string', async () => {
    const { client } = makeClient({ products: [product], groups: [sizeGroup] });
    const tooLong = await createSecureOrder(client, { ...baseParams, notes: 'x'.repeat(501) });
    expect(tooLong).toMatchObject({ ok: false, status: 400 });

    const { client: c2 } = makeClient({
      products: [product],
      groups: [sizeGroup],
      rpc: [{ data: orderRow }],
    });
    const ok = await createSecureOrder(c2, { ...baseParams, notes: 42 as never });
    expect(ok.ok).toBe(true);
  });

  it.each([0, -1, 1.5, Number.NaN, 100])('rejects quantity %s with 400', async (quantity) => {
    const { client } = makeClient({ products: [product], groups: [sizeGroup] });
    const res = await createSecureOrder(client, {
      ...baseParams,
      items: [{ productId: 'p1', quantity, optionIds: ['c1'] }],
    });
    expect(res).toMatchObject({ ok: false, status: 400 });
  });

  it('rejects item notes over 200 chars', async () => {
    const { client } = makeClient({ products: [product], groups: [sizeGroup] });
    const res = await createSecureOrder(client, {
      ...baseParams,
      items: [{ productId: 'p1', quantity: 1, optionIds: ['c1'], notes: 'x'.repeat(201) }],
    });
    expect(res).toMatchObject({ ok: false, status: 400 });
  });

  it('rejects an item with no productId', async () => {
    const { client } = makeClient({ products: [product], groups: [sizeGroup] });
    const res = await createSecureOrder(client, {
      ...baseParams,
      items: [{ productId: '', quantity: 1 }],
    });
    expect(res).toMatchObject({ ok: false, status: 400 });
  });
});

describe('createSecureOrder — product availability', () => {
  it('returns 409 when the product is no longer in this store', async () => {
    const { client } = makeClient({ products: [], groups: [] });
    const res = await createSecureOrder(client, baseParams);
    expect(res).toMatchObject({ ok: false, status: 409 });
  });

  it('names the unavailable product in the message', async () => {
    const { client } = makeClient({ products: [{ ...product, is_available: false }], groups: [] });
    const res = await createSecureOrder(client, { ...baseParams, items: [{ productId: 'p1', quantity: 1 }] });
    expect(res).toMatchObject({ ok: false, status: 409 });
    if (!res.ok) expect(res.error).toContain('شاي كرك');
  });

  it('says sold out when tracked stock reached zero', async () => {
    const { client } = makeClient({ products: [{ ...product, stock: 0 }], groups: [] });
    const res = await createSecureOrder(client, { ...baseParams, items: [{ productId: 'p1', quantity: 1 }] });
    expect(res).toMatchObject({ ok: false, status: 409 });
    if (!res.ok) expect(res.error).toContain('خلص');
  });

  it('reports the remaining count when quantity exceeds stock', async () => {
    const { client } = makeClient({ products: [{ ...product, stock: 2 }], groups: [] });
    const res = await createSecureOrder(client, { ...baseParams, items: [{ productId: 'p1', quantity: 3 }] });
    expect(res).toMatchObject({ ok: false, status: 409 });
    if (!res.ok) expect(res.error).toContain('2');
  });

  it('allows ordering an untracked product (stock null)', async () => {
    const { client } = makeClient({
      products: [{ ...product, stock: null }],
      groups: [],
      rpc: [{ data: orderRow }],
    });
    const res = await createSecureOrder(client, { ...baseParams, items: [{ productId: 'p1', quantity: 99 }] });
    expect(res.ok).toBe(true);
  });
});

describe('createSecureOrder — option rules', () => {
  it('rejects a missing required group with 400 and the group name', async () => {
    const { client } = makeClient({ products: [product], groups: [sizeGroup] });
    const res = await createSecureOrder(client, {
      ...baseParams,
      items: [{ productId: 'p1', quantity: 1, optionIds: [] }],
    });
    expect(res).toMatchObject({ ok: false, status: 400 });
    if (!res.ok) expect(res.error).toContain('الحجم');
  });

  it('rejects an unknown option id', async () => {
    const { client } = makeClient({ products: [product], groups: [sizeGroup] });
    const res = await createSecureOrder(client, {
      ...baseParams,
      items: [{ productId: 'p1', quantity: 1, optionIds: ['nope'] }],
    });
    expect(res).toMatchObject({ ok: false, status: 400 });
  });

  it('rejects an unavailable option id', async () => {
    const groups = [
      {
        ...sizeGroup,
        option_choices: [{ ...sizeGroup.option_choices[0], is_available: false }],
      },
    ];
    const { client } = makeClient({ products: [product], groups });
    const res = await createSecureOrder(client, {
      ...baseParams,
      items: [{ productId: 'p1', quantity: 1, optionIds: ['c1'] }],
    });
    expect(res).toMatchObject({ ok: false, status: 400 });
  });

  it('dedupes a repeated option id so it is charged once', async () => {
    const { client, rpc } = makeClient({
      products: [product],
      groups: [sizeGroup],
      rpc: [{ data: { ...orderRow, total_amount: 1.75 } }],
    });
    const res = await createSecureOrder(client, {
      ...baseParams,
      items: [{ productId: 'p1', quantity: 1, optionIds: ['c1', 'c1'] }],
    });
    expect(res.ok).toBe(true);
    const args = rpc.mock.calls[0]?.[1] as unknown as { p_total_amount: number; p_items: Array<{ addons: unknown[] }> };
    expect(args.p_total_amount).toBe(1.75);
    expect(args.p_items[0].addons).toHaveLength(1);
  });
});

describe('createSecureOrder — pricing', () => {
  it('adds option prices to the unit price and multiplies by quantity', async () => {
    const { client, rpc } = makeClient({
      products: [product],
      groups: [sizeGroup],
      rpc: [{ data: { ...orderRow, total_amount: 5.25 } }],
    });
    const res = await createSecureOrder(client, {
      ...baseParams,
      items: [{ productId: 'p1', quantity: 3, optionIds: ['c1'] }],
    });
    expect(res.ok).toBe(true);
    const args = rpc.mock.calls[0]?.[1] as unknown as {
      p_total_amount: number;
      p_items: Array<{ unit_price: number; addons: Array<{ price: number }> }>;
    };
    expect(args.p_items[0].unit_price).toBe(1.75);
    expect(args.p_total_amount).toBe(5.25);
    expect(args.p_items[0].addons[0].price).toBe(0.25);
  });

  it('sums multiple lines and rounds to the currency decimals', async () => {
    const second = { ...product, id: 'p2', name: 'قهوة', price: 0.1 };
    const { client, rpc } = makeClient({
      products: [product, second],
      groups: [sizeGroup],
      rpc: [{ data: { ...orderRow, total_amount: 2.05 } }],
    });
    const res = await createSecureOrder(client, {
      ...baseParams,
      items: [
        { productId: 'p1', quantity: 1, optionIds: ['c1'] }, // 1.75
        { productId: 'p2', quantity: 3, optionIds: [] }, // 0.3
      ],
    });
    expect(res.ok).toBe(true);
    const args = rpc.mock.calls[0]?.[1] as unknown as { p_total_amount: number };
    expect(args.p_total_amount).toBe(2.05);
  });

  it('rounds a 2-decimal currency (SAR) instead of leaving a third decimal', async () => {
    const { client, rpc } = makeClient({
      products: [{ ...product, price: 1.555 }],
      groups: [],
      rpc: [{ data: { ...orderRow, total_amount: 3.12 } }],
    });
    const res = await createSecureOrder(client, {
      ...baseParams,
      currency: 'SAR',
      items: [{ productId: 'p1', quantity: 2 }],
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.order.totalAmount).toBe(3.12);
    const args = rpc.mock.calls[0]?.[1] as unknown as { p_items: Array<{ unit_price: number }> };
    expect(args.p_items[0].unit_price).toBe(1.56);
  });

  it('uses a zero option price without changing the unit price', async () => {
    const { client, rpc } = makeClient({
      products: [product],
      groups: [sizeGroup],
      rpc: [{ data: { ...orderRow, total_amount: 1.5 } }],
    });
    const res = await createSecureOrder(client, {
      ...baseParams,
      items: [{ productId: 'p1', quantity: 1, optionIds: ['c2'] }],
    });
    expect(res.ok).toBe(true);
    const args = rpc.mock.calls[0]?.[1] as unknown as { p_total_amount: number };
    expect(args.p_total_amount).toBe(1.5);
  });
});

describe('createSecureOrder — RPC failures', () => {
  beforeEach(() => captureException.mockClear());

  it('maps ITEM_UNAVAILABLE to 409', async () => {
    const { client } = makeClient({
      products: [product],
      groups: [sizeGroup],
      rpc: [{ data: null, error: { message: 'ITEM_UNAVAILABLE' } }],
    });
    const res = await createSecureOrder(client, baseParams);
    expect(res).toMatchObject({ ok: false, status: 409 });
  });

  it('maps OUT_OF_STOCK to 409', async () => {
    const { client } = makeClient({
      products: [product],
      groups: [sizeGroup],
      rpc: [{ data: null, error: { message: 'OUT_OF_STOCK' } }],
    });
    const res = await createSecureOrder(client, baseParams);
    expect(res).toMatchObject({ ok: false, status: 409 });
  });

  it('maps OPTION_SELECTION_INVALID to 409', async () => {
    const { client } = makeClient({
      products: [product],
      groups: [sizeGroup],
      rpc: [{ data: null, error: { message: 'OPTION_SELECTION_INVALID' } }],
    });
    const res = await createSecureOrder(client, baseParams);
    expect(res).toMatchObject({ ok: false, status: 409 });
  });

  it('maps a network failure to 503, not 500', async () => {
    const { client } = makeClient({
      products: [product],
      groups: [sizeGroup],
      rpc: [{ data: null, error: { message: 'TypeError: fetch failed' } }],
    });
    const res = await createSecureOrder(client, baseParams);
    expect(res).toMatchObject({ ok: false, status: 503 });
  });

  it('reports an unknown failure to Sentry and returns 500', async () => {
    const { client } = makeClient({
      products: [product],
      groups: [sizeGroup],
      rpc: [{ data: null, error: { message: 'boom' } }],
    });
    const res = await createSecureOrder(client, baseParams);
    expect(res).toMatchObject({ ok: false, status: 500 });
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it('retries once on a 23505 order-number collision', async () => {
    const { client, rpc } = makeClient({
      products: [product],
      groups: [sizeGroup],
      rpc: [
        { data: null, error: { code: '23505', message: 'duplicate key' } },
        { data: orderRow },
      ],
    });
    const res = await createSecureOrder(client, baseParams);
    expect(res.ok).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('returns 503 when the collision survives the retry', async () => {
    const { client, rpc } = makeClient({
      products: [product],
      groups: [sizeGroup],
      rpc: [
        { data: null, error: { code: '23505', message: 'duplicate key' } },
        { data: null, error: { code: '23505', message: 'duplicate key' } },
      ],
    });
    const res = await createSecureOrder(client, baseParams);
    expect(res).toMatchObject({ ok: false, status: 503 });
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});

describe('createSecureOrder — success shape', () => {
  it('maps the RPC row to the order result', async () => {
    const { client } = makeClient({
      products: [product],
      groups: [sizeGroup],
      rpc: [{ data: { ...orderRow, replayed: true } }],
    });
    const res = await createSecureOrder(client, baseParams);
    expect(res).toEqual({
      ok: true,
      order: { id: 'ord-1', status: 'pending', totalAmount: 1.75, orderNumber: 12, replayed: true },
    });
  });

  it('treats a missing replayed flag as false', async () => {
    const withoutFlag = { id: 'ord-1', status: 'pending', total_amount: 1.75, order_number: 12 };
    const { client } = makeClient({
      products: [product],
      groups: [sizeGroup],
      rpc: [{ data: withoutFlag }],
    });
    const res = await createSecureOrder(client, baseParams);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.order.replayed).toBe(false);
  });
});

describe('createSecureOrder — content duplicate guard', () => {
  const guestId = '11111111-1111-4111-8111-111111111111';
  const recentIdentical = {
    id: 'ord-dup',
    status: 'pending',
    total_amount: 1.75,
    order_number: 7,
    order_items: [
      { product_id: 'p1', quantity: 1, notes: null, addons: [{ id: 'c1', name: 'كبير', price: 0.25 }] },
    ],
  };

  it('returns the recent identical order instead of creating a second one', async () => {
    const { client, rpc } = makeClient({
      products: [product],
      groups: [sizeGroup],
      orders: [recentIdentical],
      rpc: [{ data: orderRow }],
    });
    const res = await createSecureOrder(client, { ...baseParams, guestId });
    expect(res).toEqual({
      ok: true,
      order: { id: 'ord-dup', status: 'pending', totalAmount: 1.75, orderNumber: 7, replayed: true },
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('still creates an order when the recent one has different items', async () => {
    const { client, rpc } = makeClient({
      products: [product],
      groups: [sizeGroup],
      orders: [
        {
          ...recentIdentical,
          order_items: [{ product_id: 'p1', quantity: 2, notes: null, addons: [{ id: 'c1' }] }],
        },
      ],
      rpc: [{ data: orderRow }],
    });
    const res = await createSecureOrder(client, { ...baseParams, guestId });
    expect(res.ok).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('skips the guard without a guestId (POS / anonymous callers)', async () => {
    const { client, rpc } = makeClient({
      products: [product],
      groups: [sizeGroup],
      orders: [recentIdentical],
      rpc: [{ data: orderRow }],
    });
    const res = await createSecureOrder(client, baseParams);
    expect(res.ok).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

describe('orderContentSignature', () => {
  it('ignores addon order and trims notes', () => {
    const a = orderContentSignature([
      { product_id: 'p1', quantity: 1, notes: ' قليل ', addons: [{ id: 'b' }, { id: 'a' }] },
    ]);
    const b = orderContentSignature([
      { product_id: 'p1', quantity: 1, notes: 'قليل', addons: [{ id: 'a' }, { id: 'b' }] },
    ]);
    expect(a).toBe(b);
  });

  it('is order-independent across lines', () => {
    const a = orderContentSignature([
      { product_id: 'p1', quantity: 1, addons: [] },
      { product_id: 'p2', quantity: 2, addons: [] },
    ]);
    const b = orderContentSignature([
      { product_id: 'p2', quantity: 2, addons: [] },
      { product_id: 'p1', quantity: 1, addons: [] },
    ]);
    expect(a).toBe(b);
  });
});
