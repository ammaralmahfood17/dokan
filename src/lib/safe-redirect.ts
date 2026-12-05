/**
 * Is `?next=` safe to send the browser to?
 *
 * Both /login and /register accept a `next` parameter so a customer who followed a
 * protected link lands where they meant to after signing in. That parameter is
 * attacker-controllable, and `router.push(next)` on an absolute URL walks the merchant
 * off the real domain immediately after they typed their password there — the classic
 * post-login open redirect.
 *
 * Rule: only a same-origin absolute path, proven by RESOLUTION rather than by string
 * shape. A leading `/` is not enough on its own: searchParams decodes `%09` into a real
 * tab, and the URL parser strips tabs/newlines before parsing, so `/%09/evil.com`
 * resolves to `//evil.com` and leaves the origin. Verified against `new URL`.
 */

const ORIGIN = 'https://dokan.invalid';
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/;

export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const value = raw.trim();
  if (!value.startsWith('/')) return null;
  // Control characters are never legitimate in a path and are the vector above.
  if (CONTROL_CHARS.test(value)) return null;
  // "//host" and "/\host" both leave the origin once a browser normalises them.
  if (/^\/[/\\]/.test(value)) return null;

  let url: URL;
  try {
    url = new URL(value, ORIGIN);
  } catch {
    return null;
  }
  // The only proof that matters: the value must not change the origin.
  if (url.origin !== ORIGIN) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}
