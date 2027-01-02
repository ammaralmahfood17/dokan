import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Short-lived, signed proof that a guest is ordering from a table — issued when they pick
 * their table on the storefront (/{slug}), so those links stop promising an order they
 * cannot send (critique 2027-01-02, F2).
 *
 * The permanent credential is `tables.qrcode` (printed on the sheet, never in HTML). This one
 * is derived on the server, lives two hours and is bound to one table + one store, so a link
 * that leaks out of a cached storefront cannot be reused as a permanent table token.
 *
 * Format: `s.<base64url payload>.<hmac>`, verified in `lib/table-token-resolve.ts`.
 */
const PREFIX = 's.';
const TTL_MS = 2 * 60 * 60 * 1000;

export function isSignedTableToken(token: string): boolean {
  return token.startsWith(PREFIX);
}

/** Server-only secret. Falls back to the service-role key so no new deploy env is required. */
function secret(): string {
  return process.env.TABLE_SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
}

function sign(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('base64url').slice(0, 32);
}

export type TableSession = { tableId: string; projectId: string; projectSlug: string };

export function signTableSession(
  tableId: string,
  projectId: string,
  projectSlug: string,
  now: number = Date.now()
): string {
  const payload = Buffer.from(
    JSON.stringify({ t: tableId, p: projectId, s: projectSlug, e: now + TTL_MS })
  ).toString('base64url');
  return `${PREFIX}${payload}.${sign(payload)}`;
}

export function verifyTableSession(token: string, now: number = Date.now()): TableSession | null {
  if (!isSignedTableToken(token)) return null;
  const [, payload, signature] = token.split('.');
  if (!payload || !signature) return null;
  const expected = sign(payload);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
      t?: unknown;
      p?: unknown;
      s?: unknown;
      e?: unknown;
    };
    if (typeof data.t !== 'string' || typeof data.p !== 'string' || typeof data.s !== 'string') {
      return null;
    }
    if (typeof data.e !== 'number' || data.e < now) return null;
    return { tableId: data.t, projectId: data.p, projectSlug: data.s };
  } catch {
    return null;
  }
}
