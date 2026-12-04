import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/ip';
import { checkPushEndpoint } from '@/lib/push-endpoint';
import { isUuid, readJsonBody } from '@/lib/api/handler';

/**
 * POST /api/public/push/subscribe — «خلّنا نناديك حتى والتلفون مقفول»
 *
 * The customer has no session: THE ORDER IS THE CREDENTIAL. The order id is the
 * unguessable uuid the customer was handed when he ordered, and the row written
 * here is a DELIVERY ADDRESS only — the send path takes project_id from the row
 * and additionally requires the order to be 'ready', so this endpoint can never
 * be turned into a way to read anything back.
 *
 * Keyed by order (not by the device uuid the menu keeps in localStorage): a
 * customer who opens his status link on ANOTHER phone must still be notifiable,
 * and an order that exists is the only proof that a subscription is worth keeping.
 */
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

export async function POST(request: NextRequest) {
  try {
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;

    const { orderId, subscription } = parsed.body as {
      orderId?: unknown;
      subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
    };

    if (
      !isUuid(orderId) ||
      typeof subscription?.endpoint !== 'string' ||
      typeof subscription.keys?.p256dh !== 'string' ||
      typeof subscription.keys.auth !== 'string' ||
      subscription.keys.p256dh.length === 0 ||
      subscription.keys.p256dh.length > 200 ||
      subscription.keys.auth.length === 0 ||
      subscription.keys.auth.length > 100
    ) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }

    // C2 parity with the staff route: the endpoint is a URL this server POSTs to
    // on every «جاهز», so it must be a real push service over https — never an
    // internal/metadata address supplied by an anonymous caller.
    const endpoint = checkPushEndpoint(subscription.endpoint);
    if (!endpoint.ok) {
      return NextResponse.json({ error: 'بيانات الاشتراك غير صالحة' }, { status: 400 });
    }

    const ip = getClientIp(request);
    const [ipLimit, orderLimit] = await Promise.all([
      rateLimit(`ip:${ip}`, { limit: 20, windowMs: 60 * 60 * 1000, keyPrefix: 'guest-push-ip' }),
      rateLimit(`order:${orderId}`, { limit: 6, windowMs: 60 * 60 * 1000, keyPrefix: 'guest-push-order' }),
    ]);
    if (!ipLimit.allowed) {
      const res = createRateLimitResponse(ipLimit.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    if (!orderLimit.allowed) {
      const res = createRateLimitResponse(orderLimit.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    const admin = createAdminClient();
    const { data: order } = await admin
      .from('orders')
      .select('id, project_id, created_at, status')
      .eq('id', orderId)
      .maybeSingle();

    // An id nobody owns, an order older than 12h, or an order that is already
    // finished: one 404 for all of them. Never confirm that an id exists.
    if (!order) return NextResponse.json({ error: 'غير موجود' }, { status: 404 });
    if (order.status === 'cancelled' || order.status === 'delivered') {
      return NextResponse.json({ error: 'غير موجود' }, { status: 404 });
    }
    if (Date.now() - new Date(order.created_at).getTime() >= MAX_AGE_MS) {
      return NextResponse.json({ error: 'غير موجود' }, { status: 404 });
    }

    const { data: project } = await admin
      .from('projects')
      .select('is_active')
      .eq('id', order.project_id)
      .maybeSingle();
    if (!project?.is_active) {
      return NextResponse.json({ error: 'غير موجود' }, { status: 404 });
    }

    // Upsert on endpoint: the same browser re-subscribing for a newer order
    // re-binds instead of violating UNIQUE(endpoint) — the staff route's H4 rule.
    const { error } = await admin.from('guest_push_subscriptions').upsert(
      {
        project_id: order.project_id,
        order_id: order.id,
        endpoint: endpoint.endpoint,
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth,
        expires_at: new Date(Date.now() + MAX_AGE_MS).toISOString(),
      },
      { onConflict: 'endpoint' }
    );
    if (error) return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });

    return new NextResponse(null, { status: 204 });
  } catch {
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
