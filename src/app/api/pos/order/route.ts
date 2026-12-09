import { NextRequest, NextResponse, after } from 'next/server';
import { isUuid } from '@/lib/api/handler';
import * as Sentry from '@sentry/nextjs';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createSecureOrder } from '@/lib/order-pricing';
import { checkTenders, type Tender } from '@/lib/tender-split';
import type { RoundingMode, RoundingPrecision, TenderMethod } from '@/lib/cash-rounding';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import type { OrderType, PublicOrderItemInput } from '@/lib/types';

/**
 * POST /api/pos/order
 * Authenticated staff creates walk-in / drive-thru orders.
 * Same server-side pricing rules as public API.
 * Rate limited for abuse protection (even for staff).
 */
export async function POST(request: NextRequest) {
  try {
    const userClient = await createClient();
    // PERF: getSession() reads the JWT locally (~1ms) for the fast path.
    // B1: BUT a locally-read session never learns about revoked tokens —
    // a fired staff member's JWT stays "valid" until expiry. Force a
    // server-side verification via getUser() for this money-mutating route.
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
    const body = rawBody as {
      type?: OrderType;
      items?: PublicOrderItemInput[];
      notes?: string;
      projectId?: string;
      clientRequestId?: string;
      /** Optional table: a dine-in order joins that table's live session. */
      tableId?: string;
      /** Optional: how the cashier collected the money. */
      paymentMethod?: string;
      /**
       * Phase 0 split tender: one entry per method used. Takes precedence over
       * `paymentMethod` when present; the server re-checks the sum against its own
       * priced total, so an offline queue that guessed cannot settle a short bill.
       */
      payments?: { method?: string; amount?: number; tendered?: number }[];
    };

    // Wave 3: the offline queue retries with the SAME id, and the RPC is
    // idempotent on it. Optional by design — an online cashier who taps twice
    // deliberately still gets two orders (two different generated ids).
    let clientRequestId: string | null = null;
    if (body.clientRequestId !== undefined) {
      if (
        typeof body.clientRequestId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.clientRequestId)
      ) {
        return NextResponse.json({ error: 'معرّف طلب غير صالح' }, { status: 400 });
      }
      clientRequestId = body.clientRequestId;
    }

    let type: OrderType =
      body.type === 'drivethru' || body.type === 'walkin' || body.type === 'dinein'
        ? body.type
        : 'drivethru';

    // A table makes this a dine-in order by definition; accepting «walkin + table»
    // would put an order on a table that the floor plan never opens a session for.
    let tableId: string | null = null;
    if (body.tableId !== undefined && body.tableId !== null) {
      // M6: /^[0-9a-f-]{36}$/ accepted 36 hyphens — not a uuid. isUuid checks the real shape.
      if (!isUuid(body.tableId)) {
        return NextResponse.json({ error: 'معرّف طاولة غير صالح' }, { status: 400 });
      }
      tableId = body.tableId;
      type = 'dinein';
    }

    // Payment method: OPTIONAL (a cached PWA from before this shipped omits it)
    // but never guessed. Anything present and unknown used to be downgraded to
    // null, so the sale was created with paid_at NULL and the cashier had to
    // collect the same money twice — every neighbouring field is a hard 400.
    if (
      body.paymentMethod !== undefined &&
      body.paymentMethod !== null &&
      body.paymentMethod !== 'cash' &&
      body.paymentMethod !== 'benefitpay'
    ) {
      return NextResponse.json({ error: 'طريقة دفع غير صالحة' }, { status: 400 });
    }
    const paymentMethod: 'cash' | 'benefitpay' | null =
      body.paymentMethod === 'cash' || body.paymentMethod === 'benefitpay' ? body.paymentMethod : null;

    // Split tender: shape-checked here, SUM-checked later against the server's own
    // priced total (a client that guessed the total cannot settle a short bill).
    const TENDER_METHODS = new Set<TenderMethod>(['cash', 'benefitpay', 'link', 'other']);
    let tenders: Tender[] | null = null;
    if (body.payments !== undefined) {
      if (!Array.isArray(body.payments) || body.payments.length === 0 || body.payments.length > 6) {
        return NextResponse.json({ error: 'بيانات دفع غير صالحة' }, { status: 400 });
      }
      const parsed: Tender[] = [];
      for (const p of body.payments) {
        if (!p || typeof p !== 'object') {
          return NextResponse.json({ error: 'بيانات دفع غير صالحة' }, { status: 400 });
        }
        if (typeof p.method !== 'string' || !TENDER_METHODS.has(p.method as TenderMethod)) {
          return NextResponse.json({ error: 'طريقة دفع غير صالحة' }, { status: 400 });
        }
        if (typeof p.amount !== 'number' || !Number.isFinite(p.amount)) {
          return NextResponse.json({ error: 'مبلغ دفعة غير صالح' }, { status: 400 });
        }
        if (p.tendered !== undefined && (typeof p.tendered !== 'number' || !Number.isFinite(p.tendered))) {
          return NextResponse.json({ error: 'مبلغ دفعة غير صالح' }, { status: 400 });
        }
        parsed.push({ method: p.method as TenderMethod, amount: p.amount, tendered: p.tendered });
      }
      tenders = parsed;
    }

    if (!Array.isArray(body.items) || body.items.length === 0) {
      return NextResponse.json({ error: 'السلة فارغة' }, { status: 400 });
    }
    if (!body.items.every((i) => i !== null && typeof i === 'object' && typeof i.productId === 'string')) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }

    const { data: memberships } = await userClient
      .from('staff_members')
      .select('project_id, projects(currency)')
      .eq('user_id', user.id);
    const list = memberships ?? [];
    if (!list.length) {
      return NextResponse.json({ error: 'لا يوجد مشروع' }, { status: 403 });
    }
    // UX-report C2: a staff member in MULTIPLE projects must not be resolved
    // to an arbitrary store via .limit(1) (wrong-tenant orders). The POS page
    // always sends its server-rendered projectId; single-membership users are
    // grandfathered for the deploy window (cached SW/PWA clients).
    const bodyPid = (body as { projectId?: unknown }).projectId;
    let membership: (typeof list)[number];
    if (typeof bodyPid === 'string' && bodyPid) {
      if (!isUuid(bodyPid)) {
        return NextResponse.json({ error: 'معرّف متجر غير صالح' }, { status: 400 });
      }
      const hit = list.find((m) => m.project_id === bodyPid);
      if (!hit) {
        return NextResponse.json({ error: 'لست موظفًا في هذا المتجر' }, { status: 403 });
      }
      membership = hit;
    } else if (list.length === 1) {
      membership = list[0];
    } else {
      return NextResponse.json(
        { error: 'معرّف المتجر مطلوب — أنت موظف في أكثر من متجر' },
        { status: 400 }
      );
    }

    // B2: POS must also respect project activity + subscription — an owner
    // could keep using the POS after their store was deactivated/expired
    // (the public menu is cut, but the internal register wasn't). Same
    // SECURITY DEFINER RPC the public order API uses (reads
    // subscription_expires_at exactly; anon/auth can't select that column
    // due to column-scoped grants, so the RPC keeps one source of truth).
    const { data: projSlug } = await userClient
      .from('projects')
      .select('slug')
      .eq('id', membership.project_id)
      .single();
    const { data: isActive } = await userClient.rpc('is_project_publicly_available', {
      p_slug: projSlug?.slug ?? '',
    });
    if (!isActive) {
      return NextResponse.json(
        { error: 'المشروع غير نشط — يرجى التواصل مع الإدارة' },
        { status: 403 }
      );
    }

    // The table must belong to THIS project and be active. Without this check a
    // staff member of store A could attach an order to store B's table id.
    if (tableId) {
      const { data: table } = await userClient
        .from('tables')
        .select('id, is_active')
        .eq('id', tableId)
        .eq('project_id', membership.project_id)
        .maybeSingle();
      if (!table || !table.is_active) {
        return NextResponse.json({ error: 'الطاولة غير متاحة' }, { status: 400 });
      }
    }

    // Rate limit POS orders per staff user (prevent spam)
    const rateKey = `${membership.project_id}:${user.id}`;
    const limitResult = await rateLimit(rateKey, {
      limit: 30,
      windowMs: 60 * 1000,
      keyPrefix: 'pos-order',
      projectId: membership.project_id,
      callerUserId: user.id,
    });

    if (!limitResult.allowed) {
      const res = createRateLimitResponse(limitResult.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    const supabase = createAdminClient();
    // Currency comes from the nested membership.projects select above — no
    // second projects fetch needed.
    const currency =
      (membership as unknown as { projects?: { currency?: string } }).projects
        ?.currency || 'BHD';
    const result = await createSecureOrder(supabase, {
      projectId: membership.project_id,
      currency,
      tableId,
      type,
      items: body.items,
      notes: body.notes,
      callerUserId: user.id,
      // POS sales are completed on the spot — they must not reach the kitchen
      // board, so the order is created already 'delivered'.
      initialStatus: 'delivered',
      // Per-attempt id from the client: prevents a queued retry from creating a
      // second order. A deliberate double tap generates a new id, so it stays
      // two orders — the idempotency key protects RETRIES, not intent.
      clientRequestId,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    const { id: orderId, status: orderStatus, totalAmount, orderNumber } = result.order;

    // Who opened the table? The customer path leaves opened_by NULL by design;
    // a staff sale is attributable, so stamp it on the session the trigger just
    // opened. Only when it is still NULL — the first person at the table keeps
    // the credit, and a later order must not overwrite it.
    if (tableId) {
      const { data: placed } = await supabase
        .from('orders')
        .select('session_id')
        .eq('id', orderId)
        .maybeSingle();
      if (placed?.session_id) {
        await supabase
          .from('table_sessions')
          .update({ opened_by: user.id })
          .eq('id', placed.session_id)
          .is('opened_by', null);
      }
    }
    // A replay already wrote its audit row and sent its notifications on the
    // first attempt. Re-running the side effects would push «طلب جديد» twice
    // for one order — the cashier would think two tickets reached the kitchen.
    const replayed = result.order.replayed === true;

    // C3 (audit 2026-11-30): POS money is collected at the counter, so `payment_method` AND
    // `paid_at` are written BEFORE the response. The write used to live inside after(), and
    // paid_at was never written at all — every counter sale then counted as unpaid on the table
    // board (table_session_board) and blocked closing its table (TABLE_HAS_OPEN_ITEMS), and a
    // cashier had to collect the same money twice. It runs on a replay too: a retry of a sale
    // whose first attempt lost this write must repair it.
    //
    // Phase 0: the paid flip and the tender ledger row are now ONE statement inside
    // `mark_order_paid` (single method) or `settle_order_payments` (split), because a
    // ledger write that fails after the flip leaves a paid order with no tender
    // recorded and no way to repair it on retry. Both are idempotent — a replay adds
    // no second row.
    let settled: { amountPaid: number; change: number; roundingDelta: number } | null = null;
    if (tenders || paymentMethod) {
      if (tenders) {
        // Rounding is a project policy, so read it server-side; the same profile the
        // receipt and the Z-report will read.
        const { data: profileRow } = await supabase
          .from('cash_rounding_profiles')
          .select('precision, mode, only_cash')
          .eq('project_id', membership.project_id)
          .eq('is_active', true)
          .maybeSingle();
        const precision = profileRow ? (Number(profileRow.precision) as RoundingPrecision) : null;
        const profile =
          profileRow && precision !== null && [0.005, 0.01, 0.05, 0.1].includes(precision)
            ? { precision, mode: profileRow.mode as RoundingMode, onlyCash: Boolean(profileRow.only_cash) }
            : null;

        const check = checkTenders(totalAmount, tenders, profile);
        if (!check.ok) {
          const shortfall = (check.shortfall ?? 0).toFixed(3);
          const message =
            check.code === 'EMPTY'
              ? 'لا توجد دفعة مسجّلة'
              : check.code === 'BAD_AMOUNT'
                ? 'مبلغ دفعة غير صالح'
                : check.code === 'SHORT'
                  ? `المبلغ المدفوع أقل من الإجمالي — المتبقي ${shortfall}`
                  : check.code === 'OVERPAY_WITHOUT_CASH'
                    ? 'الدفع الزائد ممكن نقداً فقط'
                    : 'الباقي أكبر من المبلغ النقدي المستلم';
          // The order stays unpaid on purpose: it is saved, priced, and the cashier
          // can settle it from the unpaid screen with the right amount.
          return NextResponse.json({ error: message, orderId, totalAmount }, { status: 400 });
        }

        const { error: settleErr } = await supabase.rpc('settle_order_payments', {
          p_order_id: orderId,
          // Plain objects: the interface is a TS shape, and PostgREST takes JSON.
          p_payments: tenders.map((t) =>
            t.tendered === undefined
              ? { method: t.method, amount: t.amount }
              : { method: t.method, amount: t.amount, tendered: t.tendered }
          ),
          p_rounding_delta: check.delta,
        });
        if (settleErr) {
          console.warn('[POS] Failed to settle order payments', settleErr);
          Sentry.captureException(settleErr, { tags: { area: 'pos-settlement' } });
          return NextResponse.json(
            { error: 'تم إنشاء الطلب لكن تعذّر تسجيل الدفعة — أعد المحاولة', orderId },
            { status: 500 }
          );
        }
        settled = { amountPaid: check.paid, change: check.change, roundingDelta: check.delta };
      } else if (paymentMethod) {
        const { error: payErr } = await supabase.rpc('mark_order_paid', {
          p_order_id: orderId,
          p_payment_method: paymentMethod,
        });
        if (payErr) {
          console.warn('[POS] Failed to record payment', payErr);
          Sentry.captureException(payErr, { tags: { area: 'pos-payment' } });
          return NextResponse.json(
            { error: 'تم إنشاء الطلب لكن تعذّر تسجيل الدفع — أعد المحاولة' },
            { status: 500 }
          );
        }
        settled = { amountPaid: totalAmount, change: 0, roundingDelta: 0 };
      }
    }

    // Origin of the sale. A delivered QR order and a delivered POS sale are not
    // the same thing: only the POS sale may be voided from the register (the
    // RPC additionally requires owner/manager). Unconditional so a replay that
    // already has paid_at still gets stamped; a failure here only means the sale
    // cannot be voided from the UI, never that it is invalid.
    const { error: sourceErr } = await supabase
      .from('orders')
      .update({ source: 'pos' })
      .eq('id', orderId);
    if (sourceErr) {
      console.warn('[POS] Failed to stamp order source', sourceErr);
      Sentry.captureException(sourceErr, { tags: { area: 'pos-source' } });
    }

    // Post-create audit runs AFTER the response is sent via after() — the POS
    // staff sees the success toast immediately. The order is already delivered,
    // so there is no kitchen push/telegram: a completed sale must not ring the
    // board as «طلب جديد».
    if (!replayed) after(async () => {
      const { error: auditErr } = await supabase.from('order_audit_logs').insert({
        order_id: orderId,
        project_id: membership.project_id,
        event: 'created',
        new_status: orderStatus,
        actor_user_id: user.id,
        metadata: { type, item_count: body.items?.length || 0, payment_method: paymentMethod },
      });
      if (auditErr) {
        console.warn('[Audit] Failed to write order audit log', auditErr);
        Sentry.captureException(auditErr, { tags: { area: 'pos-audit-log' } });
      }
    });

    return NextResponse.json({
      // `replayed` lets the client (and the offline queue) log a retry as a
      // retry instead of promising a second order number.
      replayed,
      order: {
        id: orderId,
        status: orderStatus,
        totalAmount,
        orderNumber,
        // What the counter actually took, when this call settled the sale. `totalAmount`
        // stays the priced truth — a rounded sale reports its delta here instead of
        // silently changing the bill.
        ...(settled
          ? {
              amountPaid: settled.amountPaid,
              change: settled.change,
              roundingDelta: settled.roundingDelta,
            }
          : {}),
      },
    });
  } catch (err) {
    console.error('POS order API error:', err);
    Sentry.captureException(err);
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
