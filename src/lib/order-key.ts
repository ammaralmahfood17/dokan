/**
 * In-flight checkout key persistence (2026-12-16).
 *
 * The idempotency key used to live only in a React ref, and was written to
 * IndexedDB only when `fetch()` threw. A JSON error response (429/500/503)
 * therefore left nothing to restore, so a refresh, a second tab or a second
 * browser minted a new UUID and the server created a SECOND order for the same
 * cart (estikana, 2026-12-16: #49 and #52 were both cooked). Persisting the key
 * per (project, table) closes that: any retry reuses the key, so migration
 * 0014's replay guard returns the original order instead of a duplicate.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function orderKeyStorageName(projectSlug: string, tableSlug: string): string {
  return `dokan-order-key:${projectSlug}:${tableSlug}`;
}

/** A corrupted/foreign value is dropped, not trusted (it would 400 at the API). */
export function readOrderKey(name: string): string | null {
  try {
    const value = localStorage.getItem(name);
    return value && UUID_RE.test(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeOrderKey(name: string, key: string): void {
  try {
    localStorage.setItem(name, key);
  } catch {
    // privacy mode / quota — the in-memory ref still covers this page's retries
  }
}

export function clearOrderKey(name: string): void {
  try {
    localStorage.removeItem(name);
  } catch {
    // nothing to clean up if storage is blocked
  }
}
