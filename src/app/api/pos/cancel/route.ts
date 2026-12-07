import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { isUuid } from '@/lib/api/handler';
import * as Sentry from '@sentry/nextjs';

/**
 * POST /api/pos/cancel
 * Server-side order cancellation with validation.
 * - Verifies user is a staff member of the project
 * - A delivered order may be voided only when it is a POS sale from today's
 *   business day; the RPC requires owner/manager for that edge
 * - Logs to audit trail
 */
export async function POST(request: NextRequest) {
  try {
    const userClient = await createClient();
    // B1: getSession() fast local read, then force server-side JWT
    // verification via getUser() — a revoked session (fired staff) must
    // not be able to cancel orders with an unexpired-but-revoked token.
    const {
      data: { session },
    } = await userClient.auth.getSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح' }, { status: 401 });
    }

    const {
      data: { user },
      error: userErr,
    } = await userClient.auth.getUser();
    if (userErr || !user) {
      return NextResponse.json({ error: 'غير مصرح' }, { status: 401 });
    }

        // audit follow-up: a non-JSON body made request.json() throw and the catch-all
    // answered 500 + Sentry noise for input nobody validated. Same shape as the
    // verified public/order fix (W1).
    const rawBody = await request.json().catch(() => null);
    if (rawBody === null || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }
    const body = rawBody as { orderId?: string; reason?: string; refundMethod?: string };
    const { orderId } = body;
    const refundMethod =
      body.refundMethod === 'cash' || body.refundMethod === 'benefitpay' || body.refundMethod === 'other'
        ? body.refundMethod
        : null;

    // H2 (audit 2026-11-30): validate the id shape before it reaches PostgREST — a non-UUID
    // used to come back as a 400 from the database layer, indistinguishable from a real fault.
    if (!isUuid(orderId)) {
      // Deliberately NOT the body-guard's generic «بيانات غير صالحة»: this is a shape error about
      // one field, and src/app/api/body-guard.test.ts identifies the guard by that exact string.
      return NextResponse.json({ error: 'معرّف طلب غير صالح' }, { status: 400 });
    }

    // B-2: order and payment both had a limiter; this money route — the one that cancels orders
    // and restores stock — did not. Keyed on the caller, not the IP: it is an authenticated action.
    const limit = await rateLimit(`pos-cancel:${user.id}`, {
      limit: 30,
      windowMs: 60 * 1000,
      keyPrefix: 'pos-cancel',
    });
    if (!limit.allowed) {
      const res = createRateLimitResponse(limit.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    // Verify staff membership. UX-report C2: multi-project staff must be
    // authorized against the ORDER's project, not an arbitrary .limit(1) row
    // (which 404'd legitimate cancels when the picked membership differed).
    const { data: memberships } = await userClient
      .from('staff_members')
      .select('project_id')
      .eq('user_id', user.id);
    const projectIds = (memberships ?? []).map((m) => m.project_id);
    if (!projectIds.length) {
      return NextResponse.json({ error: 'لا يوجد مشروع' }, { status: 403 });
    }

    const supabase = createAdminClient();

    // Get current order state — verify it belongs to one of the user's projects
    const { data: order } = await supabase
      .from('orders')
      .select('id, status, project_id, source, created_at, paid_at, business_date')
      .eq('id', orderId)
      .in('project_id', projectIds)
      .single();

    if (!order) {
      return NextResponse.json(
        { error: 'الطلب غير موجود أو لا ينتمي لمشروعك' },
        { status: 404 }
      );
    }

    // H2 (audit 2026-11-30): cancelling restores stock and writes the ledger, so it needs the
    // same gate as creating the order (POS and public both check it). An archived or expired
    // store could otherwise keep moving inventory after its register was cut off.
    const { data: project } = await supabase
      .from('projects')
      .select('slug, deleted_at')
      .eq('id', order.project_id)
      .single();
    if (project?.deleted_at) {
      return NextResponse.json({ error: 'المشروع مؤرشف — يرجى التواصل مع الإدارة' }, { status: 403 });
    }
    const { data: isActive } = await supabase.rpc('is_project_publicly_available', {
      p_slug: project?.slug ?? '',
    });
    if (!isActive) {
      return NextResponse.json(
        { error: 'المشروع غير نشط — يرجى التواصل مع الإدارة' },
        { status: 403 }
      );
    }

    // F2 (audit 2026-11-30): the reason is REQUIRED — a forced close of stock must leave a
    // trail the merchant and the customer can both read, not a silent cancellation.
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < 1 || reason.length > 300) {
      return NextResponse.json({ error: 'سبب الإلغاء مطلوب (حتى 300 حرف)' }, { status: 400 });
    }

    // Validate: a delivered order may be VOIDED only when it came from the
    // register (source='pos') and only within the same business day — the
    // cashier-wrong-sale case. The RPC adds the real guard (owner/manager) and
    // records the cancellation + stock restore in one transaction. Anything
    // else that is already delivered stays final.
    if (order.status === 'cancelled') {
      return NextResponse.json({ error: 'الطلب ملغى مسبقاً' }, { status: 400 });
    }
    if (order.status === 'delivered') {
      // Compare against the store's OWN trading day (projects.day_end_hour), not a
      // calendar date: a 23:50 sale voided at 00:10 is the same shift, and the DB
      // guard (orders_cancel_guard → business_date) already says so. The calendar
      // version refused it with «بيع من يوم سابق».
      const { data: currentBusinessDay } = await userClient.rpc('business_date', {
        p_project_id: order.project_id,
      });
      const sameBusinessDay = Boolean(currentBusinessDay) && order.business_date === currentBusinessDay;
      if (order.source !== 'pos' || !sameBusinessDay) {
        return NextResponse.json(
          {
            error: sameBusinessDay
              ? 'لا يمكن إلغاء طلب مُسلَّم — الإلغاء متاح لبيع الكاشير فقط'
              : 'لا يمكن إلغاء بيع من يوم سابق — سجّل إرجاعاً يدوياً',
          },
          { status: 400 }
        );
      }
    }

    // The wrapper runs the state-machine RPC and stamps the reason in the same transaction.
    // Money that was collected cannot be cancelled without saying how it went
    // back. The refund is written in the SAME transaction as the cancel
    // (cancel_and_refund_order), so a cancel can never exist without its ledger
    // row; an unpaid order skips the refund entirely.
    if (order.paid_at && !refundMethod) {
      return NextResponse.json(
        {
          error: 'الطلب مدفوع — حدّد طريقة الاسترجاع (نقدي أو بنفت باي)',
          requiresRefund: true,
        },
        { status: 409 }
      );
    }

    // Narrowed into two explicit branches: TS cannot carry the `paid_at &&
    // !refundMethod` guard into a ternary, and a `?? 'cash'` default would let a
    // missing method become a real refund.
    const cancelCall = order.paid_at
      ? await supabase.rpc('cancel_and_refund_order', {
          p_order_id: orderId,
          p_expected_status: order.status,
          p_reason: reason,
          p_refund_method: refundMethod as 'cash' | 'benefitpay' | 'other',
          p_caller_user_id: user.id,
        })
      : await supabase.rpc('cancel_order_with_reason', {
          p_order_id: orderId,
          p_expected_status: order.status,
          p_reason: reason,
          p_caller_user_id: user.id,
        });
    const { data: updated, error: updateErr } = cancelCall;

    if (updateErr?.message.includes('STALE_STATUS')) {
      return NextResponse.json(
        { error: 'تعذر الإلغاء — تغيرت حالة الطلب، حدّث الصفحة وحاول مجدداً' },
        { status: 409 }
      );
    }
    if (updateErr?.message.includes('INVALID_TRANSITION')) {
      return NextResponse.json({ error: 'لا يمكن إلغاء الطلب في حالته الحالية' }, { status: 400 });
    }
    if (updateErr?.message.includes('REASON_REQUIRED')) {
      return NextResponse.json({ error: 'سبب الإلغاء مطلوب' }, { status: 400 });
    }
    // Raised by the orders_cancel_guard trigger when a caller outside the refund
    // path tries to un-collect money.
    if (updateErr?.message.includes('REFUND_REQUIRED')) {
      return NextResponse.json(
        { error: 'الطلب مدفوع — يجب تسجيل الاسترجاع أولاً', requiresRefund: true },
        { status: 409 }
      );
    }
    if (updateErr?.message.includes('VOID_NOT_POS')) {
      return NextResponse.json({ error: 'الإلغاء المباشر لطلب مُسلَّم يخص بيع الكاشير فقط' }, { status: 403 });
    }
    if (updateErr?.message.includes('VOID_NOT_TODAY')) {
      return NextResponse.json({ error: 'لا يمكن إلغاء بيع من يوم سابق — سجّل استرجاعاً' }, { status: 409 });
    }
    if (updateErr?.message.includes('ALREADY_REFUNDED')) {
      return NextResponse.json({ error: 'سبق استرجاع هذا الطلب' }, { status: 409 });
    }
    if (updateErr?.message.includes('REFUND_METHOD_REQUIRED')) {
      return NextResponse.json({ error: 'طريقة الاسترجاع مطلوبة' }, { status: 400 });
    }
    if (updateErr?.message.includes('REFUND_REQUIRES_MANAGER')) {
      return NextResponse.json({ error: 'الاسترجاع يحتاج صلاحية مالك أو مدير' }, { status: 403 });
    }
    if (updateErr?.message.includes('VOID_REQUIRES_MANAGER')) {
      return NextResponse.json(
        { error: 'إلغاء بيع مُسلَّم يحتاج صلاحية مالك أو مدير' },
        { status: 403 }
      );
    }
    if (updateErr || !updated) {
      console.error('[Cancel] transition error:', updateErr);
      // B-5: a failed money mutation that reached console and stopped there.
      Sentry.captureException(updateErr ?? new Error('advance_order_status returned no row'), {
        tags: { area: 'pos-cancel', projectIds: projectIds.length },
      });
      return NextResponse.json({ error: 'فشل إلغاء الطلب' }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[Cancel] API error:', err);
    Sentry.captureException(err, { tags: { area: 'pos-cancel' } });
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
