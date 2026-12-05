import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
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
    const { projectId, businessDay } = rawBody as { projectId?: string; businessDay?: string };
    if (!isUuid(projectId)) {
      return NextResponse.json({ error: 'projectId مطلوب' }, { status: 400 });
    }
    // An explicit business day (Asia/Bahrain date). A café that trades past
    // midnight closes the shift it actually means instead of booking 00:00-00:40.
    // Rejected shapes are 400; a future day is refused because no order exists in it.
    let day: string | null = null;
    if (businessDay !== undefined && businessDay !== null) {
      // Shape is not enough: «2026-02-31» matches the regex, then Postgres rejects
      // the cast and the route answered a caller-controlled 500. Round-trip the
      // date so only a real calendar day gets through.
      const parsed = typeof businessDay === 'string' ? new Date(`${businessDay}T00:00:00Z`) : null;
      if (
        typeof businessDay !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(businessDay) ||
        !parsed ||
        Number.isNaN(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== businessDay
      ) {
        return NextResponse.json({ error: 'تاريخ غير صالح' }, { status: 400 });
      }
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bahrain' }).format(new Date());
      if (businessDay > today) {
        return NextResponse.json({ error: 'لا يمكن إغلاق يوم لم يأتِ بعد' }, { status: 400 });
      }
      day = businessDay;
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

    // The RPC authorises with has_project_role(), which reads auth.uid() — so it
    // must be called on the USER's session client, not the service role (a
    // service-role call has no sub, auth.uid() is null, and every owner/manager
    // got 42501 "not authorized" → 500 «فشل إغلاق اليوم»). The function is
    // SECURITY DEFINER and EXECUTE is granted to `authenticated`.
    const { data: summary, error } = await userClient.rpc('close_business_day', {
      p_project_id: projectId,
      p_caller_user_id: user.id,
      ...(day ? { p_business_day: day } : {}),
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
