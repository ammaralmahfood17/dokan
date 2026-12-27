/** Minimal headers-compatible shape (NextRequest, Request, NextApiRequest). */
type WithHeaders = { headers: Headers };

/**
 * Resolve the real client IP for rate limiting.
 *
 * NEVER trust the leftmost value of `x-forwarded-for` — it is client-controllable (an attacker
 * can prepend any value and rotate it to defeat every IP-based limiter).
 *
 * `cf-connecting-ip` wins when present: Cloudflare (which fronts Render) sets it from the
 * connection it terminated, so it cannot be forged by the caller. `true-client-ip` is the same
 * signal under its other name. Only then does XFF get read, right to left, skipping empties —
 * proxies append, so the rightmost entry is the one closest to us.
 */
export function getClientIp(request: WithHeaders): string {
  for (const header of ['cf-connecting-ip', 'true-client-ip'] as const) {
    const value = request.headers.get(header)?.trim();
    if (value) return value;
  }
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const parts = forwarded.split(',');
    for (let i = parts.length - 1; i >= 0; i--) {
      const part = parts[i].trim();
      if (part) return part;
    }
  }
  const realIp = request.headers.get('x-real-ip');
  if (realIp?.trim()) return realIp.trim();
  return 'unknown';
}
