import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/ip';
import type { MyOrder } from '@/lib/types';

/**
 * GET /api/public/my-orders?projectSlug=…&guestId=…
 *
 * The customer's own recent orders for this device. `guestId` is a v4 UUID
 * minted and kept in localStorage by the menu — a capability, like the order
 * id the status page already trusts. It is scoped to the project and returns
 * no name, table, payment method or amount breakdown, so a leaked id exposes
 * the same things the success screen already shows on that device.
 */
export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url);
    const projectSlug = url.searchParams.get('projectSlug') ?? '';
    const guestId = url.searchParams.get('guestId') ?? '';

    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!UUID_RE.test(guestId) || projectSlug.length === 0 || projectSlug.length > 100) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }

    const ip = getClientIp(request);
    const [guestLimit, ipLimit] = await Promise.all([
      rateLimit(`my-orders:${projectSlug}:${guestId}`, {
        limit: 30,
        windowMs: 60 * 1000,
        keyPrefix: 'my-orders',
      }),
      rateLimit(`ip:${ip}`, { limit: 120, windowMs: 60 * 1000, keyPrefix: 'my-orders-ip' }),
    ]);
    if (!guestLimit.allowed) {
      const res = createRateLimitResponse(guestLimit.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    if (!ipLimit.allowed) {
      const res = createRateLimitResponse(ipLimit.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    const admin = createAdminClient();
    const { data: project } = await admin
      .from('projects')
      .select('id')
      .eq('slug', projectSlug)
      .single();
    if (!project) {
      return NextResponse.json({ error: 'غير موجود' }, { status: 404 });
    }

    const { data, error } = await admin
      .from('orders')
      .select(
        'id, order_number, status, total_amount, created_at, order_items(product_id, product_name, quantity, notes, addons)'
      )
      .eq('project_id', project.id)
      .eq('guest_id', guestId)
      .is('service_type', null)
      .order('created_at', { ascending: false })
      .limit(10);

    if (error) {
      return NextResponse.json({ error: 'تعذّر تحميل الطلبات' }, { status: 500 });
    }

    return NextResponse.json({ orders: (data ?? []) as unknown as MyOrder[] });
  } catch {
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
