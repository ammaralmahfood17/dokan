import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { isUuid } from '@/lib/api/handler';
import * as Sentry from '@sentry/nextjs';

/**
 * POST /api/pos/close-day  { projectId }
 * F6 (audit 2026-11-30): the end-of-day close. Owner/manager only (the RPC enforces it too);
 * writes a day_closures summary and closes the open sessions — no order is deleted.
 */
export async function POST(request: NextRequest) {
  try {
    const userClient = await createClient();
    const {
      data: { session },
    } = await userClient.auth.getSession();
    if (!session) return NextResponse.json({ error: 'غير مصرح' }, { status: 401 });

    const {
      data: { user },
      error: userErr,
    } = await userClient.auth.getUser();
    if (userErr || !user) return NextResponse.json({ error: 'غير مصرح' }, { status: 401 });

    const rawBody = await request.json().catch(() => null);
    if (rawBody === null || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }
    const { projectId } = rawBody as { projectId?: string };
    if (!isUuid(projectId)) {
      return NextResponse.json({ error: 'projectId مطلوب' }, { status: 400 });
    }

    const limit = await rateLimit(`close-day:${user.id}`, {
      limit: 5,
      windowMs: 60 * 60 * 1000,
      keyPrefix: 'close-day',
    });
    if (!limit.allowed) {
      const res = createRateLimitResponse(limit.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    const supabase = createAdminClient();
    const { data: summary, error } = await supabase.rpc('close_business_day', {
      p_project_id: projectId,
      p_caller_user_id: user.id,
    });

    if (error) {
      Sentry.captureException(error, { tags: { area: 'pos-close-day' } });
      return NextResponse.json({ error: 'فشل إغلاق اليوم' }, { status: 500 });
    }

    return NextResponse.json({ ok: true, summary });
  } catch (err) {
    console.error('[CloseDay] API error:', err);
    Sentry.captureException(err, { tags: { area: 'pos-close-day' } });
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
