import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/ip';
import { publicProjectId } from '@/lib/public-project-id';
import { waitEstimate, type WaitEstimate } from '@/lib/wait-estimate';

// UX-U1: قراءة حالة الطلب العامة (polling خفيف من شاشة النجاح).
// آمنة بحدود:
// FF2: لم يبقَ «الحالة فقط» — لكن ما يُرجع هو ما يخصّ صاحب الرابط نفسه: الحالة،
// رقم الطلب، بنود طلبه وإجماليه، وتقدير الانتظار. لا اسم ولا تلفون ولا بيانات دفع،
// والمفتاح هو UUID الطلب غير القابل للتخمين (نفس المفتاح الذي يحمي الحالة أصلاً).
//  - لا اسم ولا تلفون ولا بيانات دفع — ولا مبالغ إلا طلب هذا المستخدم نفسه
//  - تحقق tenant: الطلب يجب أن ينتمي لمشروع الـ slug (عبر admin client)
//  - rate limit: لكل ORDER (الأدق) + لكل IP + لكل مشروع
//
// Cadence (2026-10-06, owner report: the customer saw a stale status for up to
// 12s after the kitchen acted): the client polls every 2.5s for the first ~2
// minutes, then every 10s. The budgets below are sized for that, and for a
// café where every customer shares ONE carrier-NAT IP:
//   orderId  45/min  — a 2.5s poll spends 24; the headroom absorbs retries. This
//                      is the key that actually bounds abuse per order.
//   ip       600/min — ~20 customers polling at 2.5s behind one NAT IP.
//   project 2000/min — a 30-table rush at 24/min is 720.
// Each poll is two indexed reads (project by slug, order by PK), so the ceiling
// is ~33 queries/s per project — cheap for Postgres and far below the previous
// effective load, which was a 12s poll repeated by every open tab.
/**
 * «عادةً يجهز خلال ~X دقيقة» — the MEDIAN time from order creation to the
 * `ready` audit event over the last 7 days, cached per instance for 60 seconds.
 *
 * Why audit logs and not kitchen_tickets: the tenants that never opened the
 * stations board have zero rounds (0 served tickets in prod), while every order
 * that reaches «جاهز» writes one `status_changed` → `ready` row. Why median:
 * one order left open overnight drags the mean to 22 min while the median is
 * ~7 — «عادةً» must describe the normal order, not the outlier.
 *
 * Two indexed reads a minute per project — the pager polls every 2.5s, so this
 * must never be per-poll.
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

async function avgPrepMinutes(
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

async function queueSnapshot(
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

/**
 * «شنو طلبت وكم حسابه؟» — the order's own lines and total, so the customer can see
 * what the kitchen is making and what he owes without asking the counter.
 *
 * This rides the SAME capability that already gates the status answer: the order's
 * unguessable UUID. No name, phone or payment detail travels with it — only what the
 * customer himself just ordered. Lines are immutable except for a staff edit, hence
 * the minute cache.
 */
const SUMMARY_TTL_MS = 60_000;
type OrderSummary = { items: { name: string; quantity: number }[]; total: number };
const summaryCache = new Map<string, { at: number; summary: OrderSummary }>();

async function orderSummary(
  admin: ReturnType<typeof createAdminClient>,
  orderId: string,
  total: number
): Promise<OrderSummary> {
  const hit = summaryCache.get(orderId);
  if (hit && Date.now() - hit.at < SUMMARY_TTL_MS) return hit.summary;

  let items: { name: string; quantity: number }[] = [];
  try {
    const { data } = await admin
      .from('order_items')
      .select('product_name, quantity')
      .eq('order_id', orderId)
      .order('product_name', { ascending: true });
    items = ((data ?? []) as { product_name: string; quantity: number }[]).map((row) => ({
      name: row.product_name,
      quantity: row.quantity,
    }));
  } catch {
    items = [];
  }

  const summary: OrderSummary = { items, total };
  summaryCache.set(orderId, { at: Date.now(), summary });
  return summary;
}

export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url);
    const orderId = url.searchParams.get('orderId') ?? '';
    const projectSlug = url.searchParams.get('projectSlug') ?? '';

    // UUID صارم — يمنع حقن/تخمين معرفات غير صالحة
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId) ||
      projectSlug.length === 0 ||
      projectSlug.length > 100
    ) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }

    const ip = getClientIp(request);
    const [ipLimit, projectLimit, orderLimit] = await Promise.all([
      rateLimit(`ip:${ip}`, { limit: 600, windowMs: 60 * 1000, keyPrefix: 'order-status-ip' }),
      // Per (slug, caller): a single shared project pot was drained by random
      // UUIDs before the order was even resolved, so four IPs could 429 a whole
      // store's status page. The per-order key below is the real ceiling.
      rateLimit(`${projectSlug}:${ip}`, {
        limit: 2000,
        windowMs: 60 * 1000,
        keyPrefix: 'order-status',
      }),
      // Per-order is the tightest and most meaningful key: it bounds how hard a
      // single order can be polled (and so how much a single caller can spend
      // minting junk order ids is bounded by the IP key above).
      // 90, not 45: TWO pollers in this product run at 2.5s each (the success
      // screen and the pager page opened from the push link) = 48/min for one
      // order, so 45 tripped 429s in the first minute — exactly when the customer
      // is watching for «جاهز». 90 still bounds a single order tightly.
      rateLimit(orderId, { limit: 90, windowMs: 60 * 1000, keyPrefix: 'order-status-order' }),
    ]);
    if (!ipLimit.allowed) {
      const res = createRateLimitResponse(ipLimit.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    if (!projectLimit.allowed) {
      const res = createRateLimitResponse(projectLimit.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    if (!orderLimit.allowed) {
      const res = createRateLimitResponse(orderLimit.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    const admin = createAdminClient();

    // الطلب ينتمي لمشروع الـ slug؟ (join عبر projects — لا تسريب بين المتاجر)
    // The slug→id read is cached 60s per instance: this route is polled every
    // 2.5s per open tab, and the tenant id behind a slug does not move.
    const projectId = await publicProjectId(admin, projectSlug);

    if (!projectId) {
      return NextResponse.json({ error: 'غير موجود' }, { status: 404 });
    }

    const { data: order, error } = await admin
      .from('orders')
      .select('status, created_at, cancel_reason, order_number, total_amount')
      .eq('id', orderId)
      .eq('project_id', projectId)
      .maybeSingle();

    if (error || !order) {
      return NextResponse.json({ error: 'غير موجود' }, { status: 404 });
    }

    // F2 (audit 2026-11-30): a cancelled order now carries the order's own lines and
    // total, so the customer's screen can answer «شنو طلبت وكم حسابك» without asking
    // the counter. It is gated by the SAME unguessable order UUID as the status —
    // no name, phone or payment detail is added. `avgMinutes` stays for older cached
    // bundles; the queue-aware number is `etaMinutes`.
    const waiting = order.status === 'pending' || order.status === 'preparing';
    const elapsedMinutes = Math.max(
      0,
      (Date.now() - Date.parse(order.created_at)) / 60_000
    );

    let wait: WaitEstimate | null = null;
    // Orders still in the kitchen before this one (pending + preparing). Returned
    // to the screen as «قبلك N طلب» — the same number the ETA is derived from.
    let ahead: number | null = null;
    if (waiting) {
      const [baseMinutes, snapshot] = await Promise.all([
        avgPrepMinutes(admin, projectId),
        queueSnapshot(admin, projectId),
      ]);
      const placedAt = Date.parse(order.created_at);
      ahead = snapshot.openCreated.filter((at) => {
        const t = Date.parse(at);
        return Number.isFinite(t) && t < placedAt;
      }).length;
      wait = waitEstimate({ baseMinutes, ahead, served: snapshot.served });
    }

    const summary = await orderSummary(admin, orderId, Number(order.total_amount) || 0);

    return NextResponse.json({
      status: order.status,
      orderNumber: order.order_number,
      createdAt: order.created_at,
      cancelReason: order.status === 'cancelled' ? order.cancel_reason ?? null : null,
      avgMinutes: wait ? wait.etaMinutes : null,
      etaMinutes: wait ? wait.etaMinutes : null,
      ahead,
      busy: wait ? wait.busy : false,
      elapsedMinutes: Math.round(elapsedMinutes * 10) / 10,
      items: summary.items,
      total: summary.total,
    });
  } catch {
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
