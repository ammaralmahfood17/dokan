import { NextRequest, NextResponse } from 'next/server';
import { isUuid } from '@/lib/api/handler';
import * as Sentry from '@sentry/nextjs';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';

type LineEdit = { orderItemId?: string; quantity?: number };

/**
 * PATCH /api/pos/order/[orderId]
 * F3 (audit 2026-11-30): edit an order's line quantities after it was sent. Server-side re-pricing
 * and portion-stock reconciliation happen in the SECURITY DEFINER RPC; this route owns auth,
 * membership, subscription/archive and rate limiting, exactly like POST /api/pos/order.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId } = await params;
    if (!isUuid(orderId)) {
      return NextResponse.json({ error: 'معرّف طلب غير صالح' }, { status: 400 });
    }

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
    const { items } = rawBody as { items?: LineEdit[] };
    if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }
    if (
      !items.every(
        (i) =>
          i !== null &&
          typeof i === 'object' &&
          typeof i.orderItemId === 'string' &&
          isUuid(i.orderItemId) &&
          typeof i.quantity === 'number' &&
          Number.isInteger(i.quantity) &&
          i.quantity >= 0 &&
          i.quantity <= 99
      )
    ) {
      // The RPC casts the value with `(…->>'quantity')::int`, so 2.5 and 1e20
      // failed inside the database and surfaced as a 500 «فشل تعديل الطلب».
      // Quantity 0 means «delete this line», which the RPC already handles.
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }

    // Resolve the order's project server-side so a staff member cannot edit an order in a store
    // they don't belong to by guessing ids.
    const admin = createAdminClient();
    const { data: order } = await admin
      .from('orders')
      .select('project_id, status')
      .eq('id', orderId)
      .maybeSingle();
    if (!order) return NextResponse.json({ error: 'غير موجود' }, { status: 404 });

    const { data: own } = await userClient
      .from('staff_members')
      .select('project_id, projects(currency, slug)')
      .eq('user_id', user.id)
      .eq('project_id', order.project_id)
      .maybeSingle();
    if (!own) return NextResponse.json({ error: 'لست موظفًا في هذا المتجر' }, { status: 403 });

    const { data: isActive } = await userClient.rpc('is_project_publicly_available', {
      p_slug: own.projects?.slug ?? '',
    });
    if (!isActive) {
      return NextResponse.json(
        { error: 'المشروع غير نشط — يرجى التواصل مع الإدارة' },
        { status: 403 }
      );
    }

    const limit = await rateLimit(`modify-order:${user.id}`, {
      limit: 60,
      windowMs: 60 * 1000,
      keyPrefix: 'modify-order',
    });
    if (!limit.allowed) {
      const res = createRateLimitResponse(limit.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    const { data: result, error } = await admin.rpc('modify_order_items', {
      p_order_id: orderId,
      p_items: items.map((i) => ({ order_item_id: i.orderItemId, quantity: i.quantity })),
      p_caller_user_id: user.id,
    });

    if (error) {
      // Match the most specific code FIRST: 'PAID_ORDER_NOT_EDITABLE' contains
      // 'ORDER_NOT_EDITABLE' as a substring, so the old single check told a
      // cashier their paid order was "delivered or cancelled" — a rule the UI
      // never showed them. Everything the RPC can refuse gets a real message
      // instead of a 500 + Sentry noise.
      const known: Array<[code: string, message: string, status: number]> = [
        ['PAID_ORDER_NOT_EDITABLE', 'الطلب مدفوع — لا يمكن تغيير قيمته', 409],
        ['ORDER_NOT_EDITABLE', 'لا يمكن تعديل طلب تم تسليمه أو إلغاؤه', 409],
        ['ORDER_EMPTY', 'يجب أن يبقى صنف واحد على الأقل — ألغِ الطلب بدلًا من ذلك', 400],
        ['OUT_OF_INGREDIENT_STOCK', 'المكوّنات غير كافية لهذه الكمية', 409],
        ['OUT_OF_STOCK', 'الكمية أكبر من المتوفر', 409],
      ];
      const hit = known.find(([code]) => error.message.includes(code));
      if (hit) {
        return NextResponse.json({ error: hit[1] }, { status: hit[2] });
      }
      Sentry.captureException(error, { tags: { area: 'pos-modify-order' } });
      return NextResponse.json({ error: 'فشل تعديل الطلب' }, { status: 500 });
    }

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    console.error('[ModifyOrder] API error:', err);
    Sentry.captureException(err, { tags: { area: 'pos-modify-order' } });
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
