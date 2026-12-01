import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/ip';

/**
 * GET /api/public/service-request-status?id=<uuid>&projectSlug=<slug>
 *
 * Polled by the customer's table menu after they send «طلب موظف / طلب فاتورة».
 * Returns whether the staff has resolved that request, so the customer can see
 * «الموظف قادم» instead of waiting blind.
 *
 * The request id is the credential: it is a 256-bit random UUID returned only
 * to the caller by POST /api/public/{waiter,bill}, so an id cannot be guessed
 * and the project scoping is defense-in-depth. Read-only, no rate limit (a
 * poll is cheap and the id is unforgeable).
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const projectSlug = (searchParams.get('projectSlug') ?? '').trim();
    const id = (searchParams.get('id') ?? '').trim();

    if (!projectSlug || !id) {
      return NextResponse.json({ error: 'بيانات ناقصة' }, { status: 400 });
    }
    if (projectSlug.length > 64 || !/^[a-z0-9-]+$/.test(projectSlug)) {
      return NextResponse.json({ error: 'معرّف المتجر غير صالح' }, { status: 400 });
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return NextResponse.json({ error: 'معرّف الطلب غير صالح' }, { status: 400 });
    }

    // M4 (audit 2026-11-30): this endpoint runs a service-role read per call and the customer's
    // menu polls it — the sibling /api/public/order-status has three limits, this one had none.
    // 60/min per IP is well above a real poll (every 5-12s) and caps a scrape.
    const limit = await rateLimit(`srs:${getClientIp(request)}`, {
      limit: 60,
      windowMs: 60 * 1000,
      keyPrefix: 'service-request-status',
    });
    if (!limit.allowed) {
      const res = createRateLimitResponse(limit.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    const supabase = createAdminClient();

    const { data: project } = await supabase
      .from('projects')
      .select('id')
      .eq('slug', projectSlug)
      .eq('is_active', true)
      .single();
    if (!project) {
      return NextResponse.json({ error: 'المتجر غير موجود' }, { status: 404 });
    }

    const { data } = await supabase
      .from('service_requests')
      .select('is_resolved')
      .eq('id', id)
      .eq('project_id', project.id)
      .maybeSingle();

    return NextResponse.json({ resolved: data?.is_resolved === true });
  } catch (err) {
    console.error('service-request-status error:', err);
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
