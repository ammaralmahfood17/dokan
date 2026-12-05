import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { isUuid, readJsonBody } from '@/lib/api/handler';
import { sendPushToGuestOrder } from '@/lib/push';

/**
 * POST /api/staff/order-ready — fan a committed «جاهز» out to the customer's phone.
 *
 * The kitchen calls this right after `advance_order_status` has committed. It is
 * NOT the authority for the transition (the RPC is, and it enforces the state
 * machine); this only delivers the news. Two consequences shape the code:
 *
 *   * the order must ALREADY be 'ready' — a call for a pending order is a 409,
 *     so a mis-wired screen cannot page a customer about food nobody cooked;
 *   * a failure here must never look like a failed transition, which is why the
 *     kitchen fires it and forgets.
 *
 * Authentication precedes body validation (the order the shared gate in
 * lib/api/handler.ts documents): an anonymous caller must not learn the request
 * shape from a 400 that arrives ahead of the 401.
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'غير مصرح' }, { status: 401 });

    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;

    const { orderId } = parsed.body as { orderId?: unknown };
    if (!isUuid(orderId)) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }

    const limit = await rateLimit(`user:${user.id}`, {
      limit: 60,
      windowMs: 60 * 1000,
      keyPrefix: 'order-ready',
    });
    if (!limit.allowed) {
      const res = createRateLimitResponse(limit.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    const admin = createAdminClient();
    const { data: order } = await admin
      .from('orders')
      .select('id, project_id, status')
      .eq('id', orderId)
      .maybeSingle();

    if (!order) return NextResponse.json({ error: 'الطلب غير موجود' }, { status: 404 });

    // Membership BEFORE the status branch: checking `status` first let any
    // signed-in user tell "no such order" (404) from "exists, not ready" (409)
    // from "exists and ready" (403) for another store's order id. A non-member
    // now gets the same 404 an unknown id gets.
    const { data: staff } = await admin
      .from('staff_members')
      .select('user_id')
      .eq('project_id', order.project_id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!staff) return NextResponse.json({ error: 'الطلب غير موجود' }, { status: 404 });

    if (order.status !== 'ready') {
      return NextResponse.json({ error: 'الطلب ليس جاهزاً بعد' }, { status: 409 });
    }

    await sendPushToGuestOrder(order.id);

    // 204 regardless of how many devices were reached: the kitchen's action is
    // the transition, and it already succeeded. Delivery detail lives in Sentry.
    return new NextResponse(null, { status: 204 });
  } catch {
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
