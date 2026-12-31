const DB_NAME = 'dokan-pending-orders';
const STORE_NAME = 'orders';
const DB_VERSION = 1;

export type PendingOrderPayload = {
  projectSlug: string;
  tableSlug: string;
  /** Table scan token (audit T2 #1) — the replayed payload must prove the scanned table. */
  tableToken?: string;
  /** `pickup` replays without a table or a token. */
  mode?: 'pickup';
  clientRequestId: string;
  notes?: string;
  /** Device-scoped guest identity — replayed verbatim so an offline order keeps its owner. */
  guestId?: string;
  guestLabel?: string;
  /** PROD-02b — car pickup: the same fields travel with the replay. */
  guestPhone?: string;
  carPlate?: string;
  carDescription?: string;
  paymentPreference?: string;
  items: Array<{
    productId: string;
    quantity: number;
    optionIds: string[];
    notes?: string;
  }>;
};

function openPendingOrdersDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('pending order database is blocked'));
  });
}

function waitForTransaction(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function queuePendingOrder(
  id: string,
  payload: PendingOrderPayload
): Promise<void> {
  const db = await openPendingOrdersDb();
  try {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const completed = waitForTransaction(transaction);
    // queuedAt is what lets the service worker drop a stale order instead of
    // delivering yesterday's cart to the kitchen when Wi-Fi comes back.
    transaction.objectStore(STORE_NAME).put({ id, payload, queuedAt: Date.now() });
    await completed;
  } finally {
    db.close();
  }
}

export type PendingOrder = {
  id: string;
  payload: PendingOrderPayload;
  /** Absent on records written before 2026-12-06; treated as "age unknown". */
  queuedAt?: number;
};

/**
 * The page could only WRITE this queue, never read it — so a reload after a
 * failed submit minted a fresh idempotency key and could create a second order
 * while the first sat here waiting for background sync. Reading on mount is what
 * closes that hole (see menu-client's replay effect).
 */
export async function readPendingOrders(): Promise<PendingOrder[]> {
  const db = await openPendingOrdersDb();
  try {
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const completed = waitForTransaction(transaction);
    const rows = await new Promise<PendingOrder[]>((resolve, reject) => {
      const request = transaction.objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve((request.result ?? []) as PendingOrder[]);
      request.onerror = () => reject(request.error);
    });
    await completed;
    return rows;
  } finally {
    db.close();
  }
}

export async function removePendingOrder(id: string): Promise<void> {
  const db = await openPendingOrdersDb();
  try {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const completed = waitForTransaction(transaction);
    transaction.objectStore(STORE_NAME).delete(id);
    await completed;
  } finally {
    db.close();
  }
}

export async function registerPendingOrderSync(): Promise<boolean> {
  if (!('serviceWorker' in navigator) || !('SyncManager' in window)) return false;

  const registration = await navigator.serviceWorker.ready;
  const sync = (
    registration as ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
    }
  ).sync;
  if (!sync) return false;

  await sync.register('submit-pending-order');
  return true;
}
