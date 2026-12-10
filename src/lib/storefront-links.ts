/**
 * Shop links typed by a merchant on a phone (Wave 0, 2026-12-10): map, Instagram,
 * Snapchat, TikTok. A merchant types «instagram.com/shop» or «@shop» far more
 * often than a full URL, and a bare string rendered into an href is a dead link.
 *
 * Rule: only http(s) survives — anything else becomes null, because a javascript:
 * or data: href on the public menu is an injection surface, not a feature.
 * The menu component ALSO re-checks before rendering; this is the write-side half.
 */

/** '@shop' → 'https://instagram.com/shop' when the host is known. */
const HOSTS: Record<string, string> = {
  instagram: 'https://instagram.com/',
  snapchat: 'https://snapchat.com/add/',
  tiktok: 'https://tiktok.com/@',
};

export function normalizeStoreLink(
  raw: string | null | undefined,
  host?: keyof typeof HOSTS,
): string | null {
  const value = (raw ?? '').trim();
  if (!value) return null;

  // A handle, typed as «@name» — only meaningful when we know the platform.
  if (host && value.startsWith('@')) {
    return HOSTS[host] + value.slice(1);
  }

  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (!url.hostname.includes('.')) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** The map link is free-form (maps.app.goo.gl, google.com/maps, apple maps…). */
export function normalizeMapLink(raw: string | null | undefined): string | null {
  return normalizeStoreLink(raw);
}
