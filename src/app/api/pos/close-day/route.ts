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
    const { projectId, businessDay, offsetDays } = rawBody as {
      projectId?: string;
      businessDay?: string;
      offsetDays?: number;
    };
    if (!isUuid(projectId)) {
      return NextResponse.json({ error: 'projectId مطلوب' }, { status: 400 });
    }
    // An explicit business day (Asia/Bahrain date). A café that trades past
    // midnight closes the shift it actually means instead of booking 00:00-00:40.
    // Rejected shapes are 400; a future day is refused because no order exists in it.
    // The trading day is the SERVER's to decide (projects.day_end_hour), so the
    // register asks in relative terms: 0 = the shift running now, -1 = the one
    // before it. Computing "yesterday" in the browser with a 24h subtraction is
    // wrong for a cart that trades past midnight — at 02:00 with a 03:00 boundary,
    // now-24h is still TODAY's business day.
    let day: string | null = null;
    let relative: number | null = null;
    if (offsetDays !== undefined && offsetDays !== null) {
      if (!Number.isInteger(offsetDays) || offsetDays > 0 || offsetDays < -30) {
        return NextResponse.json({ error: 'تاريخ غير صالح' }, { status: 400 });
      }
      relative = offsetDays;
    }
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
      day = businessDay;
    }

    if (relative !== null || day !== null) {
      // One source of truth: the same function the report, the numbering and the
      // DB guards use. A calendar date computed here disagreed with all three
      // between 00:00 and the end-of-day hour.
      const { data: currentBusinessDay, error: dayErr } = await userClient.rpc('business_date', {
        p_project_id: projectId,
      });
      if (dayErr || !currentBusinessDay) {
        return NextResponse.json({ error: 'فشل تحديد يوم العمل' }, { status: 500 });
      }
      if (relative !== null) {
        const base = new Date(`${currentBusinessDay}T00:00:00Z`);
        base.setUTCDate(base.getUTCDate() + relative);
        day = base.toISOString().slice(0, 10);
      } else if (day! > currentBusinessDay) {
        return NextResponse.json({ error: 'لا يمكن إغلاق يوم لم يأتِ بعد' }, { status: 400 });
      }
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
      // 42501 is the RPC's has_project_role() verdict — a staff member tapped
      // the control, not a fault. It answers 403 with the Arabic message and
      // stays OUT of Sentry: three of these sat in the error stream as
      // «not authorized» 500s, which reads like a broken close-day.
      // `product-form.ts` is the precedent for this mapping.
      const code = (error as { code?: string }).code;
      if (code === '42501') {
        return NextResponse.json({ error: 'غير مصرح' }, { status: 403 });
      }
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
