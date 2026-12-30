/** Minimal headers-compatible shape (NextRequest, Request, NextApiRequest). */
type WithHeaders = { headers: Headers };

/**
 * Resolve the real client IP for rate limiting.
 *
 * NEVER trust the leftmost value of `x-forwarded-for` — it is client-controllable (an attacker
 * can prepend any value and rotate it to defeat every IP-based limiter).
 *
 * Production runs on Vercel, which overwrites `x-forwarded-for` with the real client IP before
 * the request reaches us — so the rightmost XFF entry is the one value the caller cannot forge.
 * We deliberately do NOT trust `cf-connecting-ip` or `true-client-ip`: those are Cloudflare/Akamai
 * headers, and with no such proxy in front a caller can send either and rotate it to reset every
 * IP bucket.
 */
export function getClientIp(request: WithHeaders): string {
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
