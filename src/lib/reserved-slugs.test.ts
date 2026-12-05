import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RESERVED_SLUGS, isReservedSlug } from './utils';

/**
 * `isReservedSlug` gates store creation, and a slug that collides with a real
 * top-level route is not cosmetic: the static route wins over `[projectSlug]`,
 * so the storefront 404s and every printed QR link (`/{slug}/menu/{table}`)
 * dead-ends — with no way to fix the slug from the dashboard.
 *
 * The list is therefore checked against the filesystem instead of trusted: a new
 * page under src/app fails this test until its segment is reserved.
 */
const APP_DIR = join(process.cwd(), 'src/app');

function topLevelRouteSegments(): string[] {
  return readdirSync(APP_DIR).filter((name) => {
    // Dynamic/route-group/private folders are not claimable slugs.
    if (name.startsWith('[') || name.startsWith('(') || name.startsWith('_')) return false;
    const full = join(APP_DIR, name);
    if (!statSync(full).isDirectory()) return false;
    // A folder is a public route only when it (or a nested part) answers HTML.
    return readdirSync(full).some((f) => /^page\.tsx?$/.test(f));
  });
}

describe('reserved slugs', () => {
  it('reserves every top-level route segment that answers HTML', () => {
    const missing = topLevelRouteSegments()
      .map((s) => s.toLowerCase())
      .filter((s) => !RESERVED_SLUGS.has(s));
    expect(missing, 'add these to RESERVED_SLUGS in src/lib/utils.ts').toEqual([]);
  });

  it('still rejects the known landmines', () => {
    for (const slug of ['dashboard', 'super-admin', 'terms', 'menu', 'api']) {
      expect(isReservedSlug(slug)).toBe(true);
    }
    expect(isReservedSlug('Super-Admin')).toBe(true);
  });

  it('does not reserve ordinary store names', () => {
    expect(isReservedSlug('karak-house')).toBe(false);
    expect(isReservedSlug('estikana')).toBe(false);
  });
});
