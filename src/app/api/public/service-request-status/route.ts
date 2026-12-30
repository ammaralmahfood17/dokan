import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/ip';
import { summarizeBill, type BillOrderInput } from '@/lib/table-bill';
import { pickBillSession, sessionOrderBounds } from '@/lib/table-bill-orders';
import { isValidIban, normaliseIban } from '@/lib/benefitpay';

/**
 * GET /api/public/service-request-status?id=<uuid>&projectSlug=<slug>
 *
 * Polled by the customer's table menu after they send «طلب موظف / طلب فاتورة».
 *
 * The bill is a REQUEST, not a receipt: the shop decides. Until a staff member
 * accepts it (`service_requests.approved_at`), this endpoint answers
 * `approved: false` and NO bill data — the customer's bundle cannot talk itself
 * into seeing a bill the shop has not accepted.
 *
 * The request id is the credential: it is a 256-bit random UUID returned only
 * to the caller by POST /api/public/{waiter,bill}, so an id cannot be guessed
 * and the project scoping is defense-in-depth.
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

    // M4 (audit 2026-11-30): this endpoint runs a service-account query per call
    // and the customer's menu polls it, so it carries the same per-IP budget as
    // its sibling /api/public/order-status.
    const gate = await rateLimit(`srs:${getClientIp(request)}`, {
      limit: 60,
      windowMs: 60 * 1000,
      keyPrefix: 'service-request-status',
    });
    if (!gate.allowed) {
      const res = createRateLimitResponse(gate.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    const supabase = createAdminClient();

    const { data: project } = await supabase
      .from('projects')
      .select('id, currency, iban')
      .eq('slug', projectSlug)
      .eq('is_active', true)
      .single();
    if (!project) {
      return NextResponse.json({ error: 'بيانات الطلب غير موجودة' }, { status: 404 });
    }

    const { data: row } = await supabase
      .from('service_requests')
      .select('type, is_resolved, approved_at, table_id, created_at, tables(number)')
      .eq('id', id)
      .eq('project_id', project.id)
      .maybeSingle();

    if (!row) {
      return NextResponse.json(
        { resolved: false, approved: false, bill: null },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }

    const resolved = row.is_resolved === true;
    // Resolving means the staff finished with the REQUEST (it leaves their board).
    // It does NOT mean the guest stopped needing the bill: the guest may still be
    // transferring the amount, and «تم» was tapped before they finished. So the
    // bill keeps being served once it was accepted, resolved or not.
    const approved = row.type === 'bill' && row.approved_at !== null;

    const body: {
      resolved: boolean;
      approved: boolean;
      bill: ReturnType<typeof summarizeBill> & {
        currency: string;
        tableNumber: number | null;
        /** The account the guest transfers to; null means the shop collects cash. */
        iban: string | null;
      } | null;
    } = {
      resolved,
      approved,
      bill: approved
        ? {
            currency: project.currency,
            tableNumber: row.tables?.number ?? null,
            // A malformed IBAN is worse than none: it would send money to an
            // account nobody owns, so it is validated here, not in the browser.
            iban: project.iban && isValidIban(project.iban) ? normaliseIban(project.iban) : null,
            ...summarizeBill(
              await loadSessionOrders(supabase, row.table_id, project.id, row.created_at)
            ),
          }
        : null,
    };

    return NextResponse.json(body, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    console.error('service-request-status error:', err);
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}

/**
 * Everything the table ordered in the sitting the bill request belongs to.
 *
 * The request carries only a table and a time, so the sitting is resolved by
 * THAT time — see `pickBillSession`. Resolving it as "the newest open session"
 * broke the moment the staff closed a settled table: there was no open session
 * left, and the fallback returned every order the table had ever had (a settled
 * 2.8 BHD table answered 56.6 BHD on 2026-12-30). No matching sitting means an
 * empty bill, never the table's history. Cancelled orders are dropped and paid
 * ones are kept (they were eaten) while the summary keeps them out of «المتبقي».
 */
async function loadSessionOrders(
  supabase: ReturnType<typeof createAdminClient>,
  tableId: string,
  projectId: string,
  requestCreatedAt: string
): Promise<BillOrderInput[]> {
  const { data: sessions } = await supabase
    .from('table_sessions')
    .select('opened_at, closed_at')
    .eq('table_id', tableId)
    .lte('opened_at', requestCreatedAt)
    .order('opened_at', { ascending: false })
    .limit(5);

  const session = pickBillSession(sessions, requestCreatedAt);
  if (!session) return [];

  const bounds = sessionOrderBounds(session);
  let query = supabase
    .from('orders')
    .select('total_amount, paid_at, status, order_items(product_name, quantity, unit_price, addons)')
    .eq('table_id', tableId)
    .eq('project_id', projectId)
    .neq('status', 'cancelled')
    .gte('created_at', bounds.from);

  if (bounds.to) query = query.lte('created_at', bounds.to);

  const { data: orders } = await query.order('created_at', { ascending: true });
  return (orders ?? []) as unknown as BillOrderInput[];
}
