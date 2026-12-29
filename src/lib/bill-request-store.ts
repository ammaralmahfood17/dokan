/**
 * Where the guest's bill request id survives a reload.
 *
 * The bill is served by /api/public/service-request-status?id=<request>, and the
 * id is the ONLY credential for that read. It used to live in component state,
 * so a refresh (or the phone locking and the tab reloading itself) lost the bill
 * the shop had already accepted — the guest saw «فاتورتي» disappear.
 *
 * Stored per project+table, with a timestamp: a bill from last night must not
 * reappear on tonight's table, so anything older than BILL_REQUEST_TTL_MS is
 * forgotten. Every helper is defensive — storage throws in Safari private mode
 * and in some in-app browsers, and a bill that fails to be remembered must not
 * break the screen that asked for it.
 */

const PREFIX = 'dokan.bill-request';

/** Longer than a sitting, shorter than «tomorrow». */
export const BILL_REQUEST_TTL_MS = 12 * 60 * 60 * 1000;

export function billRequestKey(projectSlug: string, tableSlug: string): string {
  return `${PREFIX}.${projectSlug}.${tableSlug}`;
}

export function rememberBillRequest(
  key: string,
  id: string,
  now: number = Date.now()
): void {
  try {
    globalThis.localStorage.setItem(key, JSON.stringify({ id, at: now }));
  } catch {
    // storage unavailable — the bill still works for this page view
  }
}

export function recallBillRequest(
  key: string,
  now: number = Date.now()
): string | null {
  let raw: string | null = null;
  try {
    raw = globalThis.localStorage.getItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as { id?: unknown; at?: unknown };
    const id = typeof parsed.id === 'string' ? parsed.id : '';
    const at = typeof parsed.at === 'number' ? parsed.at : 0;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return null;
    }
    if (now - at > BILL_REQUEST_TTL_MS) return null;
    return id;
  } catch {
    return null;
  }
}

export function forgetBillRequest(key: string): void {
  try {
    globalThis.localStorage.removeItem(key);
  } catch {
    // nothing to do
  }
}
