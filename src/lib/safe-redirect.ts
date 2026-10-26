/**
 * Is `?next=` safe to send the browser to?
 *
 * Both /login and /register accept a `next` parameter so a customer who followed a
 * protected link lands where they meant to after signing in. That parameter is
 * attacker-controllable, and `router.push(next)` on an absolute URL walks the merchant
 * off the real domain immediately after they typed their password there — the classic
 * post-login open redirect.
 *
 * Rule: only a same-origin absolute path. Rejected: anything that is not rooted at `/`,
 * `//host` (protocol-relative), and `/\host` (browsers treat the backslash as a slash).
 */
export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const value = raw.trim();
  if (!value.startsWith('/')) return null;
  // "//host" and "/\host" both leave the origin once a browser normalises them.
  if (/^\/[/\\]/.test(value)) return null;
  return value;
}
