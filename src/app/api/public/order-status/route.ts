import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/ip';
import { summarizePrep } from '@/lib/kitchen-stats';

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
 * Today's average prep time (Asia/Bahrain), cached per instance for 60s.
 *
 * The pager polls every 2.5s; hitting kitchen_tickets on every poll would add
 * two queries per polled order. One read a minute per project is enough for an
 * estimate that only claims «عادةً يجهز خلال ~X دقيقة».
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
    const ymd = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bahrain',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const dayStart = new Date(`${ymd}T00:00:00+03:00`).toISOString();
    const { data: served } = await admin
      .from('kitchen_tickets')
      .select('id, fired_at, served_at')
      .eq('project_id', projectId)
      .eq('status', 'served')
      .not('served_at', 'is', null)
      .gte('fired_at', dayStart);
    const stats = summarizePrep(
      (served ?? []) as { id: string; fired_at: string; served_at: string | null }[],
      []
    );
    minutes = stats.avg === null ? null : Math.max(1, Math.round(stats.avg));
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
    const { data: project } = await admin
      .from('projects')
      .select('id')
      .eq('slug', projectSlug)
      .single();

    if (!project) {
      return NextResponse.json({ error: 'غير موجود' }, { status: 404 });
    }

    const { data: order, error } = await admin
      .from('orders')
      .select('status, created_at, cancel_reason, order_number')
      .eq('id', orderId)
      .eq('project_id', project.id)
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
        ? await avgPrepMinutes(admin, project.id)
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
