import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/ip';
import { publicProjectId } from '@/lib/public-project-id';
import { waitEstimate, type WaitEstimate } from '@/lib/wait-estimate';
import { avgPrepMinutes, queueSnapshot } from '@/lib/queue-snapshot';
import { isValidIban, normaliseIban } from '@/lib/benefitpay';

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
      // PROD-02b: `type/service_type/arrived_at` drive the «وصلت» button on the tracking
      // page — booleans only, no phone, plate or car description leaves this route.
      .select('status, created_at, cancel_reason, order_number, total_amount, type, service_type, arrived_at, payment_claimed_at, payment_preference, paid_at')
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
    // PROD-04 — a car pickup pays at the car: if the store has an IBAN the tracking
    // page offers the transfer details and «أرسلت التحويل». The IBAN is the same
    // public account the table bill sheet already shows. Table orders get null here
    // (their bill sheet carries it).
    const isPickup = order.type === 'walkin' && order.service_type === null;
    let pickupIban: string | null = null;
    if (isPickup) {
      const { data: project } = await admin.from('projects').select('iban').eq('id', projectId).maybeSingle();
      pickupIban = project?.iban && isValidIban(project.iban) ? normaliseIban(project.iban) : null;
    }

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
      // PROD-02b: car pickup ⇒ the tracking page offers «وصلت».
      pickup: isPickup,
      arrived: Boolean(order.arrived_at),
      // PROD-04: the claim-state, the stated preference, and (pickup only) the IBAN.
      paymentClaimed: Boolean(order.payment_claimed_at),
      paymentPreference: isPickup ? (order.payment_preference ?? null) : null,
      paid: Boolean(order.paid_at),
      iban: pickupIban,
    });
  } catch {
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
