'use client';

import { useSyncExternalStore } from 'react';

/**
 * Should this navigation prefetch the next route?
 *
 * The shell used to gate prefetching on `(pointer: fine)` alone: a phone never
 * prefetched, so every tab tap waited for a full server render (two auth/project
 * round-trips + the page's own queries) before the next screen painted. Tabs are
 * the one place the user hops back and forth all shift — prefetching them is what
 * makes the hop feel instant.
 *
 * The data argument that disabled it still holds, so it is respected directly:
 *   - Save-Data: on  → no prefetch (the user asked for less traffic),
 *   - effectiveType 2g/slow-2g → no prefetch.
 * Everything else (wifi, 3g+, unknown) prefetches.
 *
 * SSR snapshot is `false`: a prefetch hint has no meaning in server markup and a
 * `true` there would make the first client render disagree with the HTML.
 */
type Connection = {
  saveData?: boolean;
  effectiveType?: string;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
};

function subscribe(onChange: () => void) {
  const connection = (navigator as Navigator & { connection?: Connection }).connection;
  connection?.addEventListener?.('change', onChange);
  return () => connection?.removeEventListener?.('change', onChange);
}

function connectionAllowsPrefetch(): boolean {
  const connection = (navigator as Navigator & { connection?: Connection }).connection;
  if (!connection) return true;
  if (connection.saveData) return false;
  if (connection.effectiveType && /(^|-)(slow-2g|2g)$/.test(connection.effectiveType)) return false;
  return true;
}

export function useNavPrefetch(): boolean {
  return useSyncExternalStore(subscribe, connectionAllowsPrefetch, () => false);
}
