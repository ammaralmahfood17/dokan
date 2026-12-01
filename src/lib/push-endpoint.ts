/**
 * C2 (audit 2026-11-30): a Web Push endpoint is a URL the SERVER posts to on every new order.
 * The route used to check only its type and length, so a staff account could register
 * `http://169.254.169.254/…` (cloud metadata) or any internal address and make Vercel issue the
 * request — a server-side request forgery with an authenticated-but-unprivileged caller.
 *
 * The allow-list is the set of hosts real push services use. Anything else is refused at
 * subscribe time, before the row is stored, so a bad endpoint can never reach webpush.
 */

/** Exact hosts, plus the wildcard suffixes browsers actually hand out. */
const EXACT_HOSTS = new Set([
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'web.push.apple.com',
]);

const SUFFIX_HOSTS = ['.notify.windows.com', '.push.apple.com', '.push.services.mozilla.com'];

export type PushEndpointCheck =
  | { ok: true; endpoint: string }
  | { ok: false; reason: 'malformed' | 'not_https' | 'credentials' | 'host' };

export function checkPushEndpoint(raw: unknown): PushEndpointCheck {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 512) {
    return { ok: false, reason: 'malformed' };
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'malformed' };
  }

  // http (or any other scheme) is not a push service and is exactly what an SSRF probe looks like.
  if (url.protocol !== 'https:') return { ok: false, reason: 'not_https' };
  // user:pass@host is a classic way to smuggle a different authority past a naive check.
  if (url.username || url.password) return { ok: false, reason: 'credentials' };

  const host = url.hostname.toLowerCase();
  const allowed =
    EXACT_HOSTS.has(host) || SUFFIX_HOSTS.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
  if (!allowed) return { ok: false, reason: 'host' };

  return { ok: true, endpoint: url.toString() };
}
