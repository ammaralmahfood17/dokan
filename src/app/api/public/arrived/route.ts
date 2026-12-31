import { NextRequest, NextResponse, after } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { tooLargeBody } from '@/lib/api/handler';
import { getClientIp } from '@/lib/ip';
import { sendPushToProject } from '@/lib/push';
import { carSummary } from '@/lib/car-pickup';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * «وصلت» — the customer parked and is waiting for the order in his car (PROD-02b).
 *
 * The only credential is the order UUID, the same one the tracking page already
 * carries (and the same one /api/public/order-status honours). The write is one
 * boolean transition, idempotent: the first tap sets arrived_at, every later tap
 * answers already=true and does NOT push again — staff must not be pinged twice
 * for one car.
 *
 * Gates: rate-limited per IP and per order; order must belong to the slug's
 * project; must be a car pickup (`type = walkin`, no service_type); must not be
 * cancelled; must be fresh (12h, like the push subscription contract). Returns
 * nothing about the customer — no name, no phone, no total.
 */
export async function POST(request: NextRequest) {
  try {
    const tooLarge = tooLargeBody(request);
    if (tooLarge) return tooLarge;

    const body = (await request.json().catch(() => null)) as {
      projectSlug?: string;
      orderId?: string;
    } | null;
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }

    const projectSlug = typeof body.projectSlug === 'string' ? body.projectSlug : '';
    const orderId = typeof body.orderId === 'string' ? body.orderId : '';
    if (!projectSlug || projectSlug.length > 100 || !UUID_RE.test(orderId)) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }

    const ip = getClientIp(request);
    const [ipLimit, orderLimit] = await Promise.all([
      rateLimit(`ip:${ip}`, { limit: 30, windowMs: 60 * 1000, keyPrefix: 'public-arrived-ip' }),
      rateLimit(orderId, { limit: 10, windowMs: 10 * 60 * 1000, keyPrefix: 'public-arrived-order' }),
    ]);
    if (!ipLimit.allowed || !orderLimit.allowed) {
      const res = createRateLimitResponse((!ipLimit.allowed ? ipLimit : orderLimit).resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    const admin = createAdminClient();

    // The slug is a tenant filter, not the credential: a valid uuid from another
    // store's order answers the same 404 as an unknown one.
    const { data: project } = await admin
      .from('projects')
      .select('id')
      .eq('slug', projectSlug)
      .maybeSingle();
    if (!project) {
      return NextResponse.json({ error: 'الطلب غير موجود' }, { status: 404 });
    }

    const { data: order } = await admin
      .from('orders')
      .select('id, order_number, type, service_type, status, created_at, arrived_at, car_plate, car_description')
      .eq('id', orderId)
      .eq('project_id', project.id)
      .maybeSingle();

    if (!order || order.status === 'cancelled') {
      return NextResponse.json({ error: 'الطلب غير موجود' }, { status: 404 });
    }
    if (order.type !== 'walkin' || order.service_type !== null) {
      return NextResponse.json({ error: 'هذا الطلب ليس طلب سيارة' }, { status: 400 });
    }
    if (Date.now() - Date.parse(order.created_at) > 12 * 60 * 60 * 1000) {
      return NextResponse.json({ error: 'انتهت صلاحية هذا الطلب' }, { status: 410 });
    }

    if (order.arrived_at) {
      return NextResponse.json({ ok: true, already: true });
    }

    const { data: stamped, error } = await admin
      .from('orders')
      .update({ arrived_at: new Date().toISOString() })
      .eq('id', order.id)
      .is('arrived_at', null)
      .select('id')
      .maybeSingle();
    if (error) {
      console.error('[arrived] update failed', error);
      return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
    }
    if (!stamped) {
      // A concurrent tap won the race — still a success, and the winner pushed.
      return NextResponse.json({ ok: true, already: true });
    }

    const car = carSummary(order.car_plate, order.car_description);
    after(async () => {
      await sendPushToProject(project.id, {
        title: '🚗 الزبون وصل',
        body: `طلب #${order.order_number}${car ? ` — ${car}` : ''} يستلم سيارته الحين`,
        url: '/dashboard/orders',
        tag: `arrived-${order.id}`,
      }).catch(() => {});
    });

    return NextResponse.json({ ok: true, already: false });
  } catch (err) {
    console.error('[arrived] failed', err);
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
