import { NextRequest, NextResponse } from 'next/server';
import { isUuid } from '@/lib/api/handler';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';

type Moved = { orderItemId?: string; quantity?: number };

/**
 * POST /api/pos/order/[orderId]/split
 *
 * Phase 4b — move some lines onto a new check. Auth, membership, store availability and
 * the limit live here; the move itself (lines, totals, ingredient ledger, audit) is one
 * transaction in `split_order`, so a half-split cannot exist.
 */
export async function POST(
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
      data: { user },
      error: userErr,
    } = await userClient.auth.getUser();
    if (userErr || !user) return NextResponse.json({ error: 'غير مصرح' }, { status: 401 });

    const body = await request.json().catch(() => null);
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }
    const { items } = body as { items?: Moved[] };
    if (
      !Array.isArray(items) ||
      items.length === 0 ||
      items.length > 50 ||
      !items.every(
        (i) =>
          i !== null &&
          typeof i === 'object' &&
          typeof i.orderItemId === 'string' &&
          isUuid(i.orderItemId) &&
          typeof i.quantity === 'number' &&
          Number.isInteger(i.quantity) &&
          i.quantity >= 1 &&
          i.quantity <= 99
      )
    ) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: order } = await admin
      .from('orders')
      .select('project_id')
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

    const limit = await rateLimit(`split-order:${user.id}`, {
      limit: 20,
      windowMs: 60 * 1000,
      keyPrefix: 'split-order',
    });
    if (!limit.allowed) {
      const res = createRateLimitResponse(limit.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    const { data: result, error } = await admin.rpc('split_order', {
      p_order_id: orderId,
      p_items: items.map((i) => ({ order_item_id: i.orderItemId, quantity: i.quantity })),
      p_caller_user_id: user.id,
    });

    if (error) {
      // The RPC's refusals are codes; the cashier gets a sentence they can act on.
      const known: Array<[code: string, message: string, status: number]> = [
        ['PAID_ORDER_NOT_EDITABLE', 'الطلب مدفوع — لا يمكن تقسيمه', 409],
        ['ORDER_NOT_EDITABLE', 'لا يمكن تقسيم طلب تم تسليمه أو إلغاؤه', 409],
        ['ITEM_ALREADY_FIRED', 'صنف دخل المطبخ — لا يمكن نقله إلى فاتورة أخرى', 409],
        ['QUANTITY_TOO_LARGE', 'الكمية المنقولة أكبر من كمية الصنف', 400],
        ['ORDER_EMPTY', 'يجب أن يبقى صنف واحد على الأقل في الفاتورة الأصلية', 400],
        ['ITEM_NOT_IN_ORDER', 'الصنف لا ينتمي لهذا الطلب', 400],
        ['NOTHING_TO_SPLIT', 'اختر صنفاً واحداً على الأقل', 400],
      ];
      const match = known.find(([code]) => error.message.includes(code));
      if (match) return NextResponse.json({ error: match[1] }, { status: match[2] });
      return NextResponse.json({ error: 'فشل تقسيم الفاتورة' }, { status: 500 });
    }

    return NextResponse.json(result ?? {});
  } catch {
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
