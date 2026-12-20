import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/ip';
import { publicProjectId } from '@/lib/public-project-id';

// UX-U1: قراءة حالة الطلب العامة (polling خفيف من شاشة النجاح).
// آمنة بحدود:
//  - إرجاع الحالة فقط (status + created_at) — لا أرقام/مبالغ/بيانات زبون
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
  return minutes;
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
      .select('status, created_at, cancel_reason, order_number')
      .eq('id', orderId)
      .eq('project_id', projectId)
      .maybeSingle();

    if (error || !order) {
      return NextResponse.json({ error: 'غير موجود' }, { status: 404 });
    }

    // F2 (audit 2026-11-30): a cancelled order now carries the reason the staff entered, so the
    // customer's screen can say WHY (نفد الصنف / خطأ في الإدخال …) instead of a bare «أُلغي».
    // orderNumber is the daily sequence the counter calls out («طلب 42») — it is what the
    // customer needs to be paged and to collect, and it is not personal data. Amounts, items
    // and any customer identity still never leave this route.
    // A soft estimate for the waiting states only — never an invented countdown:
    // null when the kitchen has not served anything today yet.
    const avgMinutes =
      order.status === 'pending' || order.status === 'preparing'
        ? await avgPrepMinutes(admin, projectId)
        : null;

    return NextResponse.json({
      status: order.status,
      orderNumber: order.order_number,
      createdAt: order.created_at,
      cancelReason: order.status === 'cancelled' ? order.cancel_reason ?? null : null,
      avgMinutes,
    });
  } catch {
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
