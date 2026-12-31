import type { createAdminClient } from '@/lib/supabase/admin';

/**
 * The kitchen's live queue + its measured pace — extracted from
 * /api/public/order-status (2026-12-31) so the pre-order wait estimate
 * (/api/public/wait-estimate, PROD-02a) and the post-order status share ONE
 * implementation and one per-instance cache.
 */
const PREP_TTL_MS = 60_000;
const prepCache = new Map<string, { at: number; minutes: number | null }>();

/**
 * Caps a per-project cache (audit #7, 2026-12-30). Both maps are keyed by project
 * id and only written on a miss, so their ceiling is the number of tenants — small
 * today, unbounded by construction. Trim the oldest entry once the map is past the
 * cap so a long-lived instance cannot accumulate one entry per store ever seen.
 */
const MAX_CACHE_ENTRIES = 200;
function trimCache<V>(cache: Map<string, V>) {
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

export async function avgPrepMinutes(
  admin: ReturnType<typeof createAdminClient>,
  projectId: string
): Promise<number | null> {
  const hit = prepCache.get(projectId);
  if (hit && Date.now() - hit.at < PREP_TTL_MS) return hit.minutes;
  let minutes: number | null = null;
  try {
    const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const { data: readyEvents } = await admin
      .from('order_audit_logs')
      .select('order_id, created_at')
      .eq('project_id', projectId)
      .eq('new_status', 'ready')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(400);
    const events = (readyEvents ?? []) as { order_id: string; created_at: string }[];
    if (events.length > 0) {
      const { data: orders } = await admin
        .from('orders')
        .select('id, created_at')
        .in('id', events.map((e) => e.order_id));
      const createdAt = new Map(
        ((orders ?? []) as { id: string; created_at: string }[]).map((o) => [o.id, o.created_at])
      );
      const durations: number[] = [];
      for (const e of events) {
        const c = createdAt.get(e.order_id);
        if (!c) continue;
        const m = (new Date(e.created_at).getTime() - new Date(c).getTime()) / 60_000;
        // 4h cap: this is an estimate for a normal order, not a queue simulation.
        if (Number.isFinite(m) && m > 0 && m < 240) durations.push(m);
      }
      if (durations.length >= 5) {
        durations.sort((a, b) => a - b);
        const mid = Math.floor(durations.length / 2);
        const med =
          durations.length % 2 ? durations[mid] : (durations[mid - 1] + durations[mid]) / 2;
        minutes = Math.max(1, Math.round(med));
      }
    }
  } catch {
    minutes = null;
  }
  prepCache.set(projectId, { at: Date.now(), minutes });
  trimCache(prepCache);
  return minutes;
}

/**
 * The live queue: how many orders the kitchen still owes, and how fast it has been
 * clearing them. Cached briefly because the same order page asks every 2.5s and the
 * queue does not change meaningfully inside a breath.
 *
 * `openCreated` is the list, not a count, so `ahead` can be computed per order
 * (how many were placed BEFORE this one) without a query per poll.
 */
const THROUGHPUT_WINDOW_MS = 30 * 60_000;
const QUEUE_TTL_MS = 20_000;
const queueCache = new Map<string, { at: number; openCreated: string[]; served: number }>();

export async function queueSnapshot(
  admin: ReturnType<typeof createAdminClient>,
  projectId: string
): Promise<{ openCreated: string[]; served: number }> {
  const hit = queueCache.get(projectId);
  if (hit && Date.now() - hit.at < QUEUE_TTL_MS) {
    return { openCreated: hit.openCreated, served: hit.served };
  }

  let openCreated: string[] = [];
  let served = 0;
  try {
    const since = new Date(Date.now() - THROUGHPUT_WINDOW_MS).toISOString();
    const [open, readyNow] = await Promise.all([
      admin
        .from('orders')
        .select('created_at')
        .eq('project_id', projectId)
        .in('status', ['pending', 'preparing'])
        // A `pending` row from yesterday is unclosed paperwork, not a customer
        // standing in front of the counter — counting it would inflate the wait forever.
        .gte('created_at', new Date(Date.now() - 12 * 3_600_000).toISOString())
        .order('created_at', { ascending: true })
        .limit(200),
      admin
        .from('order_audit_logs')
        .select('id', { count: 'exact', head: true })
        .eq('project_id', projectId)
        .eq('new_status', 'ready')
        .gte('created_at', since),
    ]);
    openCreated = ((open.data ?? []) as { created_at: string }[]).map((o) => o.created_at);
    served = readyNow.count ?? 0;
  } catch {
    // A failed snapshot must not break the status answer: the estimate is the
    // courtesy, the status is the product.
    openCreated = [];
    served = 0;
  }

  queueCache.set(projectId, { at: Date.now(), openCreated, served });
  trimCache(queueCache);
  return { openCreated, served };
}
