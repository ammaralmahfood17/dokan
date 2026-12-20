/**
 * slug → project id, cached in the instance for 60 seconds.
 *
 * The public polling routes (order-status every 2.5s per open tab, my-orders)
 * each resolved the tenant with a separate `projects` read before touching the
 * row they were actually asked for — a second round trip on every poll. The id
 * behind a slug changes only on rename, so a 60s per-instance cache removes that
 * read from the hot path without ever serving a different tenant: the row query
 * still filters by the resolved id, and a miss simply re-reads.
 */
import type { createAdminClient } from '@/lib/supabase/admin';

type Admin = ReturnType<typeof createAdminClient>;

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; id: string | null }>();

export async function publicProjectId(admin: Admin, slug: string): Promise<string | null> {
  const hit = cache.get(slug);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.id;

  const { data } = await admin.from('projects').select('id').eq('slug', slug).maybeSingle();
  const id = (data as { id: string } | null)?.id ?? null;
  cache.set(slug, { at: Date.now(), id });
  return id;
}
