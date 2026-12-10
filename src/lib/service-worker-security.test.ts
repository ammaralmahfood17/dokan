import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

type FetchEvent = {
  request: { url: string; method: string; mode: string };
  respondWith(response: Promise<Response>): void;
};

type SyncEvent = {
  tag: string;
  waitUntil(response: Promise<void>): void;
};

type WorkerEvent = FetchEvent | SyncEvent;

function createPendingOrderDb(initial: Array<{ id: string; payload: unknown }>) {
  const records = new Map(initial.map((record) => [record.id, record]));

  return {
    records,
    indexedDB: {
      open: vi.fn(() => {
        const request: {
          result?: unknown;
          error?: unknown;
          onsuccess?: () => void;
          onerror?: () => void;
          onblocked?: () => void;
          onupgradeneeded?: () => void;
        } = {};

        queueMicrotask(() => {
          request.result = {
            close: vi.fn(),
            objectStoreNames: { contains: () => true },
            createObjectStore: vi.fn(),
            transaction: (_name: string, mode: string) => {
              const transaction: {
                error: unknown;
                oncomplete?: () => void;
                onerror?: () => void;
                onabort?: () => void;
                objectStore: () => {
                  getAll: () => Record<string, unknown>;
                  delete: (id: string) => Record<string, unknown>;
                };
              } = {
                error: null,
                oncomplete: undefined,
                onerror: undefined,
                onabort: undefined,
                objectStore: () => ({
                  getAll: () => {
                    const read: Record<string, unknown> = {};
                    queueMicrotask(() => {
                      read.result = [...records.values()];
                      (read.onsuccess as (() => void) | undefined)?.();
                    });
                    return read;
                  },
                  delete: (id: string) => {
                    const deletion: Record<string, unknown> = {};
                    queueMicrotask(() => {
                      records.delete(id);
                      (deletion.onsuccess as (() => void) | undefined)?.();
                      if (mode === 'readwrite') transaction.oncomplete?.();
                    });
                    return deletion;
                  },
                }),
              };
              return transaction;
            },
          };
          request.onsuccess?.();
        });
        return request;
      }),
    },
  };
}

function loadServiceWorker(
  fetchMock: ReturnType<typeof vi.fn>,
  indexedDB: unknown = {},
  windowClients: Array<{ postMessage: ReturnType<typeof vi.fn> }> = []
) {
  const handlers = new Map<string, (event: WorkerEvent) => void>();
  const cacheOpen = vi.fn();
  const showNotification = vi.fn();
  const source = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8');

  vm.runInNewContext(source, {
    URL,
    Response,
    fetch: fetchMock,
    indexedDB,
    caches: {
      open: cacheOpen,
      keys: vi.fn(async () => []),
      match: vi.fn(async () => undefined),
      delete: vi.fn(async () => true),
    },
    self: {
      addEventListener: (name: string, handler: (event: WorkerEvent) => void) => {
        handlers.set(name, handler);
      },
      skipWaiting: vi.fn(),
      clients: {
        claim: vi.fn(),
        matchAll: vi.fn(async () => windowClients),
      },
      registration: { showNotification },
      location: { host: 'localhost:3000' },
    },
  });

  return { handlers, cacheOpen, showNotification };
}

function loadFetchHandler(fetchMock: ReturnType<typeof vi.fn>) {
  const { handlers, cacheOpen } = loadServiceWorker(fetchMock);
  const handler = handlers.get('fetch') as ((event: FetchEvent) => void) | undefined;
  if (!handler) throw new Error('service worker fetch handler was not registered');
  return { handler, cacheOpen };
}

async function dispatch(handler: (event: FetchEvent) => void, path: string) {
  let responsePromise: Promise<Response> | undefined;
  handler({
    request: { url: `https://dokan.test${path}`, method: 'GET', mode: 'cors' },
    respondWith(response) {
      responsePromise = response;
    },
  });
  if (!responsePromise) throw new Error('request was not handled');
  return responsePromise;
}

describe('service worker private-data policy', () => {
  it('returns JSON 503 without caching an offline API request', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('offline');
    });
    const { handler, cacheOpen } = loadFetchHandler(fetchMock);

    const response = await dispatch(handler, '/api/staff/notification-prefs');

    expect(response.status).toBe(503);
    expect(response.headers.get('content-type')).toContain('application/json');
    await expect(response.json()).resolves.toEqual({ error: 'offline' });
    expect(cacheOpen).not.toHaveBeenCalled();
  });

  it('serves dashboard requests from the network without touching cache storage', async () => {
    const fetchMock = vi.fn(async () => new Response('private dashboard'));
    const { handler, cacheOpen } = loadFetchHandler(fetchMock);

    const response = await dispatch(handler, '/dashboard/orders?_rsc=abc');

    await expect(response.text()).resolves.toBe('private dashboard');
    expect(cacheOpen).not.toHaveBeenCalled();
  });
});

describe('service worker pending-order sync', () => {
  const pending = {
    id: 'request-1',
    payload: { projectSlug: 'cafe', tableSlug: 't1', items: [] },
  };

  async function dispatchSync(
    handler: (event: SyncEvent) => void
  ): Promise<void> {
    let work: Promise<void> | undefined;
    handler({
      tag: 'submit-pending-order',
      waitUntil(response) {
        work = response;
      },
    });
    if (!work) throw new Error('sync event was not handled');
    return work;
  }

  it('deletes a successful order and informs open windows', async () => {
    const db = createPendingOrderDb([pending]);
    const client = { postMessage: vi.fn() };
    const fetchMock = vi.fn(async () =>
      Response.json({
        order: {
          id: 'order-1',
          status: 'pending',
          totalAmount: 3.25,
          orderNumber: 7,
        },
      })
    );
    const { handlers } = loadServiceWorker(fetchMock, db.indexedDB, [client]);
    const sync = handlers.get('sync') as ((event: SyncEvent) => void) | undefined;
    if (!sync) throw new Error('sync handler was not registered');

    await dispatchSync(sync);

    expect(db.records.has(pending.id)).toBe(false);
    expect(client.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'PENDING_ORDER_SUBMITTED', id: pending.id })
    );
  });

  it('keeps retryable server failures and rejects the sync event', async () => {
    const db = createPendingOrderDb([pending]);
    const fetchMock = vi.fn(async () => new Response('unavailable', { status: 503 }));
    const { handlers } = loadServiceWorker(fetchMock, db.indexedDB);
    const sync = handlers.get('sync') as ((event: SyncEvent) => void) | undefined;
    if (!sync) throw new Error('sync handler was not registered');

    await expect(dispatchSync(sync)).rejects.toThrow('require retry');
    expect(db.records.has(pending.id)).toBe(true);
  });

  it('drops permanent client failures and reports the API error', async () => {
    const db = createPendingOrderDb([pending]);
    const client = { postMessage: vi.fn() };
    const fetchMock = vi.fn(async () =>
      Response.json({ error: 'المنتج لم يعد متاحاً' }, { status: 400 })
    );
    const { handlers } = loadServiceWorker(fetchMock, db.indexedDB, [client]);
    const sync = handlers.get('sync') as ((event: SyncEvent) => void) | undefined;
    if (!sync) throw new Error('sync handler was not registered');

    await dispatchSync(sync);

    expect(db.records.has(pending.id)).toBe(false);
    expect(client.postMessage).toHaveBeenCalledWith({
      type: 'PENDING_ORDER_FAILED',
      id: pending.id,
      error: 'المنتج لم يعد متاحاً',
    });
  });

  // 429 is the rate limiter, not a verdict on the order. Treating it like any
  // other 4xx deleted a real order exactly when the shop was busiest.
  it('keeps a rate-limited order and asks for another sync', async () => {
    const db = createPendingOrderDb([pending]);
    const fetchMock = vi.fn(async () => new Response('slow down', { status: 429 }));
    const { handlers } = loadServiceWorker(fetchMock, db.indexedDB);
    const sync = handlers.get('sync') as ((event: SyncEvent) => void) | undefined;
    if (!sync) throw new Error('sync handler was not registered');

    await expect(dispatchSync(sync)).rejects.toThrow('require retry');
    expect(db.records.has(pending.id)).toBe(true);
  });

  // A cart queued before closing time must not reach the kitchen the next day.
  it('drops an order older than the TTL without calling the API', async () => {
    const stale = { ...pending, queuedAt: Date.now() - 16 * 60 * 1000 };
    const db = createPendingOrderDb([stale]);
    const fetchMock = vi.fn(async () => new Response('{}'));
    const { handlers } = loadServiceWorker(fetchMock, db.indexedDB);
    const sync = handlers.get('sync') as ((event: SyncEvent) => void) | undefined;
    if (!sync) throw new Error('sync handler was not registered');

    await dispatchSync(sync);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.records.has(stale.id)).toBe(false);
  });
});

describe('service worker push notifications', () => {
  it('keeps the new-order alert and the guest «جاهز» on screen', async () => {
    const { handlers, showNotification } = loadServiceWorker(vi.fn());
    const push = handlers.get('push') as ((event: unknown) => void) | undefined;
    if (!push) throw new Error('push handler was not registered');

    const fire = async (data: Record<string, unknown>) => {
      let handled = false;
      let work: Promise<unknown> | undefined;
      push({
        data: { json: () => data },
        waitUntil: (promise: Promise<unknown>) => {
          handled = true;
          work = promise;
        },
      });
      if (!handled) throw new Error('push event was not handled');
      await work;
    };

    await fire({ title: 'طلب جديد', body: 'طلب #7', tag: 'order-abc', url: '/dashboard/kitchen' });
    expect(showNotification).toHaveBeenLastCalledWith(
      'طلب جديد',
      expect.objectContaining({ requireInteraction: true, tag: 'order-abc' })
    );

    // 2026-12-10 (owner request, after watching a competitor's pager): the customer's
    // «جاهز» is the alert they may be waiting for with the phone in a pocket, so it now
    // stays on the lock screen and rings a longer pattern. A guest alert that slides
    // away after five seconds is a pop-up, not a pager.
    await fire({ title: 'طلبك جاهز', body: 'استلم طلبك', tag: 'ready-abc' });
    const options = showNotification.mock.calls.at(-1)?.[1] as Record<string, unknown>;
    expect(options.requireInteraction).toBe(true);
    expect(options.vibrate).toEqual([500, 200, 500, 200, 500, 200, 800]);
  });
});
