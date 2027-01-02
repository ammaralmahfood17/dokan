/**
 * Public write gate — audit 2026-10-05 (Task 2, finding #1, CRITICAL).
 *
 * A public order must prove WHICH table it belongs to using the 128-bit scan token printed
 * in that table's QR code (`tables.qrcode`, uniquely indexed, unreadable by `anon`).
 * The table slug alone is guessable AND is published by the storefront page
 * (`/[projectSlug]` links every active table), so it can never authorise a write.
 *
 * Why the rollout switch instead of a hard requirement from day one: QR sheets printed
 * before the fix do not carry the token, and breaking every existing sheet would stop real
 * customers from ordering. While `REQUIRE_TABLE_TOKEN` is off, a tokenless order is still
 * accepted — but the route records `token_present: false` in the order audit log and emits a
 * Sentry warning, which is how the flip is justified with data instead of hope.
 *
 * A supplied-but-wrong token is ALWAYS a 404, in the window as well (amendment A6): a caller
 * that sends junk is not a customer holding an old sheet, and treating junk as "no token"
 * would let an attacker duck the window's tight tokenless budget by padding the field.
 *
 * Pure and dependency-free on purpose: this is the rule that closes a Critical, so it is
 * unit-tested (see public-write-guard.test.ts) rather than only exercised through the route.
 */

/** 128 bits, lowercase hex — the shape `tables.qrcode` is generated in. */
export const TOKEN_RE = /^[0-9a-f]{32}$/;

/** The message a customer sees when their link has no usable token. */
export const MISSING_TOKEN_ERROR =
  'امسح رمز الطاولة (QR) لتأكيد طلبك — الرمز موجود على طاولتك';

/** A token was sent but cannot be one: same 404 a non-matching token gets. */
export const INVALID_TOKEN_ERROR = 'رمز الطاولة غير صالح';

export type TokenDecision =
  | { ok: true; token: string }
  | { ok: false; status: 403 | 404; error: string };

/**
 * The rollout switch, read in ONE place so the guard and the route cannot disagree about
 * whether enforcement is on (amendment A6 reads it for the tokenless budget).
 */
export function isTableTokenRequired(): boolean {
  // Fail CLOSED: only the literal `false` opens the rollout window. A missing or
  // misspelled value in production used to mean "no token needed", which is the
  // one state where anyone holding a printed table link can inject orders.
  // Development stays open so a local `next dev` can order without a QR sheet.
  const flag = process.env.REQUIRE_TABLE_TOKEN;
  if (flag === 'false') return false;
  if (flag === 'true') return true;
  return process.env.NODE_ENV === 'production';
}

/**
 * Validate the caller-supplied table scan token.
 *
 * @param rawToken  whatever arrived in the request body (any JSON type)
 * @param enforce   `REQUIRE_TABLE_TOKEN === 'true'` at the call site; injected so the
 *                  decision is testable without touching process.env
 */
export function requireTableToken(
  rawToken: unknown,
  enforce: boolean = isTableTokenRequired()
): TokenDecision {
  // ── Nothing was supplied ──
  if (rawToken === undefined || rawToken === null || rawToken === '') {
    // Rollout window: accept the tokenless order, but return an EMPTY token (never the raw
    // value), so the route records the absence instead of pretending it matched.
    if (!enforce) return { ok: true, token: '' };
    return { ok: false, status: 403, error: MISSING_TOKEN_ERROR };
  }

  const raw = typeof rawToken === 'string' ? rawToken.trim() : '';

  // A signed storefront link (`s.…`, see lib/table-link-token.ts) is verified by the route:
  // it is base64url and case-sensitive, so it must not be lowercased or matched by TOKEN_RE.
  if (raw.startsWith('s.')) {
    if (raw.length <= 2 || raw.length > 512) {
      return { ok: false, status: 404, error: INVALID_TOKEN_ERROR };
    }
    return { ok: true, token: raw };
  }
  const token = raw.toLowerCase();

  // ── A token WAS supplied ──
  // Malformed (or not a string at all): 404, in the window too. Accepting it as "tokenless"
  // would hand an attacker a way around the window's 10/min budget — and no real QR sheet
  // produces a value that fails TOKEN_RE.
  if (!TOKEN_RE.test(token)) {
    return { ok: false, status: 404, error: INVALID_TOKEN_ERROR };
  }

  // Well-formed: the route resolves it against the table via the RPC. Returning it as-is is
  // what makes a wrong-but-well-formed token a 404 downstream instead of a tokenless accept.
  return { ok: true, token };
}
