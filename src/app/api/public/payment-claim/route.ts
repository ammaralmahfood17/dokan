import { NextRequest, NextResponse, after } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { tooLargeBody } from '@/lib/api/handler';
import { getClientIp } from '@/lib/ip';
import { sendPushToProject } from '@/lib/push';
import { requireTableToken } from '@/lib/public-write-guard';
import { isSignedTableToken } from '@/lib/table-link-token';
import { resolveSignedTable } from '@/lib/table-token-resolve';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * «أرسلت التحويل» (PROD-04) — a guest says he has paid by bank transfer.
 *
 * It records ONLY that claim (orders.payment_claimed_at) and NOTHING about money:
 * paid_at stays NULL, the bill stays open, the kitchen never stops waiting for it.
 * Staff verify the transfer, then close the table / hand over the car — and the
 * «تم التسليم» button asks for exactly that confirmation when a claim is on the order.
 *
 * Two shapes, two credentials:
 *   { projectSlug, orderId }                       car pickup → the order's own uuid
 *   { projectSlug, tableSlug, tableToken }         table bill → the table's scan token
 *                                                  (same rule as /api/public/order)
 * Idempotent: a second tap answers already=true and does not ping the staff again.
 * Rate-limited per IP and per order/table.
 */
export async function POST(request: NextRequest) {
  try {
    const tooLarge = tooLargeBody(request);
    if (tooLarge) return tooLarge;

    const body = (await request.json().catch(() => null)) as {
      projectSlug?: string;
      orderId?: string;
      tableSlug?: string;
      tableToken?: string;
    } | null;
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }

    const projectSlug = typeof body.projectSlug === 'string' ? body.projectSlug : '';
    const orderId = typeof body.orderId === 'string' ? body.orderId : '';
    const tableSlug = typeof body.tableSlug === 'string' ? body.tableSlug : '';
    const isCar = orderId !== '';

    if (!projectSlug || projectSlug.length > 100 || (isCar ? !UUID_RE.test(orderId) : !tableSlug || tableSlug.length > 100)) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }

    const ip = getClientIp(request);
    const scopeKey = isCar ? `order:${orderId}` : `table:${projectSlug}:${tableSlug}`;
    const [ipLimit, scopeLimit] = await Promise.all([
      rateLimit(`ip:${ip}`, { limit: 30, windowMs: 60 * 1000, keyPrefix: 'public-claim-ip' }),
      rateLimit(scopeKey, { limit: 6, windowMs: 10 * 60 * 1000, keyPrefix: 'public-claim-scope' }),
    ]);
    if (!ipLimit.allowed || !scopeLimit.allowed) {
      const res = createRateLimitResponse((!ipLimit.allowed ? ipLimit : scopeLimit).resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    const admin = createAdminClient();
    const { data: project } = await admin
      .from('projects')
      .select('id')
      .eq('slug', projectSlug)
      .maybeSingle();
    if (!project) {
      return NextResponse.json({ error: 'الطلب غير موجود' }, { status: 404 });
    }

    let claimed = 0;
    let already = false;
    let orderNumber: number | null = null;
    let tag = '';

    if (isCar) {
      const { data: order } = await admin
        .from('orders')
        .select('id, order_number, type, service_type, status, paid_at, payment_claimed_at')
        .eq('id', orderId)
        .eq('project_id', project.id)
        .maybeSingle();
      if (!order || order.status === 'cancelled') {
        return NextResponse.json({ error: 'الطلب غير موجود' }, { status: 404 });
      }
      if (order.type !== 'walkin' || order.service_type !== null) {
        return NextResponse.json({ error: 'هذا الطلب ليس طلب سيارة' }, { status: 400 });
      }
      if (order.paid_at || order.payment_claimed_at) {
        return NextResponse.json({ ok: true, already: true, claimed: 0 });
      }
      const { data: stamped, error } = await admin
        .from('orders')
        .update({ payment_claimed_at: new Date().toISOString() })
        .eq('id', order.id)
        .is('payment_claimed_at', null)
        .select('id')
        .maybeSingle();
      if (error) {
        console.error('[payment-claim] update failed', error);
        return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
      }
      if (!stamped) return NextResponse.json({ ok: true, already: true, claimed: 0 });
      claimed = 1;
      already = false;
      orderNumber = order.order_number;
      tag = `claim-${order.id}`;
    } else {
      // Same token gate as /api/public/order: a table claim needs the scanned token
      // (or the slug only inside the rollout window, with its own tight budget).
      const tokenDecision = requireTableToken(body.tableToken);
      if (!tokenDecision.ok) {
        return NextResponse.json({ error: tokenDecision.error }, { status: tokenDecision.status });
      }

      let tableId: string | null = null;
      if (tokenDecision.token !== '') {
        if (isSignedTableToken(tokenDecision.token)) {
          // A storefront table link (`s.…`): verified with HMAC instead of the QR RPC.
          const signed = await resolveSignedTable(
            admin,
            tokenDecision.token,
            project.id,
            projectSlug,
            tableSlug
          );
          if (!signed) {
            return NextResponse.json({ error: 'الطاولة غير موجودة أو رمز الطاولة غير صالح' }, { status: 404 });
          }
          tableId = signed.id;
        } else {
        const { data: resolved } = await admin.rpc('resolve_table_by_token', {
          p_project_slug: projectSlug,
          p_table_token: tokenDecision.token,
        });
        const row = (resolved as { id: string; number: number } | null) ?? null;
        if (!row) {
          return NextResponse.json({ error: 'الطاولة غير موجودة أو رمز الطاولة غير صالح' }, { status: 404 });
        }
        const { data: byId } = await admin.from('tables').select('slug').eq('id', row.id).maybeSingle();
        if (!byId || byId.slug !== tableSlug) {
          return NextResponse.json({ error: 'الطاولة غير موجودة أو رمز الطاولة غير صالح' }, { status: 404 });
        }
        tableId = row.id;
        }
      } else {
        const { data: bySlug } = await admin
          .from('tables')
          .select('id')
          .eq('slug', tableSlug)
          .eq('project_id', project.id)
          .eq('is_active', true)
          .maybeSingle();
        if (!bySlug) {
          return NextResponse.json({ error: 'الطاولة غير موجودة أو رمز الطاولة غير صالح' }, { status: 404 });
        }
        tableId = bySlug.id;
      }

      const { data: session } = await admin
        .from('table_sessions')
        .select('id')
        .eq('table_id', tableId)
        .eq('project_id', project.id)
        .is('closed_at', null)
        .order('opened_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!session) {
        return NextResponse.json({ ok: true, already: true, claimed: 0 });
      }

      const { data: unpaid } = await admin
        .from('orders')
        .select('id, order_number')
        .eq('session_id', session.id)
        .eq('project_id', project.id)
        .is('paid_at', null)
        .is('payment_claimed_at', null)
        .is('service_type', null)
        .neq('status', 'cancelled');
      if (!unpaid || unpaid.length === 0) {
        return NextResponse.json({ ok: true, already: true, claimed: 0 });
      }

      const { data: stamped, error } = await admin
        .from('orders')
        .update({ payment_claimed_at: new Date().toISOString() })
        .in('id', unpaid.map((o) => o.id))
        .is('payment_claimed_at', null)
        .select('id');
      if (error) {
        console.error('[payment-claim] table update failed', error);
        return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
      }
      claimed = stamped?.length ?? 0;
      if (claimed === 0) return NextResponse.json({ ok: true, already: true, claimed: 0 });
      already = false;
      orderNumber = unpaid[0]?.order_number ?? null;
      tag = `claim-table-${session.id}`;
    }

    after(async () => {
      await sendPushToProject(project.id, {
        title: '💸 الزبون يقول حوّل',
        body: `طلب #${orderNumber ?? ''} — تأكد من وصول المبلغ قبل التسليم`,
        url: '/dashboard/orders',
        tag,
      }).catch(() => {});
    });

    return NextResponse.json({ ok: true, claimed, already });
  } catch (err) {
    console.error('[payment-claim] failed', err);
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
