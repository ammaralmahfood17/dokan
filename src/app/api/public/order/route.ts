import { NextRequest, NextResponse, after } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { createAdminClient } from '@/lib/supabase/admin';
import { isOpenAt, parseOpeningHours } from '@/lib/opening-hours';
import {
  normaliseCarDescription,
  normalisePaymentPreference,
  normalisePhone,
  normalisePlate,
} from '@/lib/car-pickup';
import { createSecureOrder } from '@/lib/order-pricing';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { tooLargeBody } from '@/lib/api/handler';
import { getClientIp } from '@/lib/ip';
import { isTableTokenRequired, requireTableToken } from '@/lib/public-write-guard';
import { isSignedTableToken } from '@/lib/table-link-token';
import { resolveSignedTable } from '@/lib/table-token-resolve';
import { sendPushToProject } from '@/lib/push';
import { sendTelegramAlert } from '@/lib/telegram';
import { formatMoney, money, currencyDecimals } from '@/lib/utils';
import type { PublicOrderItemInput } from '@/lib/types';

export async function POST(request: NextRequest) {
  try {
    const tooLarge = tooLargeBody(request);
    if (tooLarge) return tooLarge;
    // A non-JSON body (or an empty one) made `request.json()` throw, and the route's
    // catch-all answered 500 — an unauthenticated caller could spend the error budget and
    // fill Sentry. The repo's own e2e/resilience.spec.ts R1 asserts the 400 contract.
    const body = (await request.json().catch(() => null)) as {
      projectSlug?: string;
      tableSlug?: string;
      /**
       * Table scan token (tables.qrcode) from the printed QR. Audit 2026-10-05: the slug
       * alone used to authorise the write, which let anyone inject orders into any active
       * store — the storefront page publishes every table slug.
       */
      tableToken?: string;
      items?: PublicOrderItemInput[];
      notes?: string;
      /**
       * Idempotency key (migration 0014). The client mints ONE uuid per
       * checkout attempt and reuses it for every retry — the offline queue in
       * public/sw.js replays the exact same payload, so without this a lost
       * response means a second real order.
       */
      clientRequestId?: string;
      /** Device-scoped guest identity — groups one customer's orders at a shared table. */
      guestId?: string;
      /** REQUIRED since 2026-12-05 (owner decision): the name the staff calls the
       *  order by. A blank/missing one is a 400, never an anonymous ticket. */
      guestLabel?: string;
      /** `pickup` = car pickup: no table, no QR token (PROD-02b). */
      mode?: 'pickup';
      /** PROD-02b — required on the pickup path; everything else is optional. */
      guestPhone?: string;
      carPlate?: string;
      carDescription?: string;
      paymentPreference?: string;
    };

    // `await request.json()` returns null for the literal body `null` — valid
    // JSON, so nothing throws at parse time. Destructuring it then raised a
    // TypeError that surfaced as a 500 on a caller-supplied input, i.e. an
    // unauthenticated visitor could fill the Sentry quota with junk. Reject a
    // non-object body here, with the same 400 as any other malformed input.
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }

    const { projectSlug, tableSlug, items, notes, clientRequestId, mode } = body;
    const isPickup = mode === 'pickup';

    if (!projectSlug || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }
    // A dine-in order is identified by its table; pickup has none by design.
    if (!isPickup && !tableSlug) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }
    if (!items.every((i) => i !== null && typeof i === 'object' && typeof i.productId === 'string')) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }

    // Cap slug length — a 1MB slug would blow up the rate-limit key/query.
    if (projectSlug.length > 100 || (tableSlug ?? '').length > 100) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }

    // Idempotency key must be a real uuid. Accept it only in that exact shape:
    // the value goes into a uuid column, and an unvalidated string would turn
    // a malformed body into a 500 from the cast instead of a clean 400. A key
    // that is present but wrong is REJECTED (not ignored) — silently dropping
    // it would quietly re-open the duplicate-order bug.
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (clientRequestId !== undefined && clientRequestId !== null) {
      if (typeof clientRequestId !== 'string' || !UUID_RE.test(clientRequestId)) {
        return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
      }
    }
    const idempotencyKey = typeof clientRequestId === 'string' ? clientRequestId : null;

    // Guest identity. The LABEL is required (owner decision 2026-12-05): the
    // kitchen calls an order by its name on a shared table, so an anonymous
    // ticket is a ticket nobody can hand over. Shape is strict (string, 40 chars
    // after trim) and a blank one is a 400, not an order with no name.
    let guestId: string | null = null;
    if (body.guestId !== undefined && body.guestId !== null) {
      if (typeof body.guestId !== 'string' || !UUID_RE.test(body.guestId)) {
        return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
      }
      guestId = body.guestId;
    }
    if (body.guestLabel !== undefined && body.guestLabel !== null && typeof body.guestLabel !== 'string') {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }
    const guestLabel = typeof body.guestLabel === 'string' ? body.guestLabel.trim().slice(0, 40) : '';
    // Emptiness is checked LATER (just before the insert): a closed store must
    // still answer «موقوف» and an unknown table must still 404, so a missing name
    // cannot mask a real refusal.

    // Rate limit per (project, IP) + per IP. A slug-only budget let one
    // client 429 an entire store's ordering (2026-09-20 hardening: key
    // includes the caller IP so the store budget is per customer; the
    // separate ip key still caps one IP across stores).
    const ip = getClientIp(request);
    const rateKey = `${projectSlug}:${ip}`;
    // Two independent rate-limit checks — run in parallel (each is a DB
    // round-trip; serializing them added ~250ms of pure latency).
    const [limitResult, ipLimitResult] = await Promise.all([
      rateLimit(rateKey, { limit: 20, windowMs: 60 * 1000, keyPrefix: 'public-order' }),
      // The per-(project, IP) key above is the meaningful bound on one store.
      // This one only stops one IP spraying MANY stores, and Bahraini mobile
      // carriers put many customers behind one CGNAT address — 30/min across a
      // mall's shared carrier IP was close enough to a busy Friday to refuse
      // real customers. 120 keeps the cap without measuring the carrier.
      rateLimit(`ip:${ip}`, { limit: 120, windowMs: 60 * 1000, keyPrefix: 'public-order-ip' }),
    ]);

    if (!limitResult.allowed) {
      const res = createRateLimitResponse(limitResult.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    if (!ipLimitResult.allowed) {
      const res = createRateLimitResponse(ipLimitResult.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    // Pickup is the one write with no table token in front of it (the QR proves the customer
    // is physically in the store; a pickup link does not). 20/min from one IP was enough to
    // fill a kitchen's screen and its Telegram feed with orders nobody placed (audit
    // 2026-12-27). A real customer retries a submit, not twenty in a minute.
    if (isPickup) {
      const pickupLimit = await rateLimit(`${projectSlug}:pickup:${ip}`, {
        limit: 4,
        windowMs: 60 * 1000,
        keyPrefix: 'public-order-pickup',
      });
      if (!pickupLimit.allowed) {
        const res = createRateLimitResponse(pickupLimit.resetIn);
        return NextResponse.json({ error: res.error }, { status: res.status });
      }
    }

    // 0. Table scan token — audit T2 #1 (CRITICAL). Deliberately AFTER the rate limits so
    //    that every request is counted (a guard placed first would let an attacker hammer
    //    the endpoint with malformed tokens without ever touching a budget).
    const tokenDecision = isPickup ? { ok: true as const, token: '' } : requireTableToken(body.tableToken);
    if (!tokenDecision.ok) {
      return NextResponse.json({ error: tokenDecision.error }, { status: tokenDecision.status });
    }
    const tableToken = tokenDecision.token;

    // A6 (rollout-window hardening): while enforcement is OFF a tokenless order is still
    // accepted — the merchant's already-printed sheets have to keep working — so that window
    // carries a TIGHT budget of its own on top of the general one. The general budget is sized
    // for customers; a tokenless flood is not a customer pattern: 10/min and 60/h per project.
    if (!isPickup && tableToken === '' && !isTableTokenRequired()) {
      const [tokenlessMinute, tokenlessHour] = await Promise.all([
        rateLimit(projectSlug, { limit: 10, windowMs: 60 * 1000, keyPrefix: 'public-order-notoken' }),
        rateLimit(projectSlug, {
          limit: 60,
          windowMs: 60 * 60 * 1000,
          keyPrefix: 'public-order-notoken-hour',
        }),
      ]);
      if (!tokenlessMinute.allowed) {
        const res = createRateLimitResponse(tokenlessMinute.resetIn);
        return NextResponse.json({ error: res.error }, { status: res.status });
      }
      if (!tokenlessHour.allowed) {
        const res = createRateLimitResponse(tokenlessHour.resetIn);
        return NextResponse.json({ error: res.error }, { status: res.status });
      }

      // The flip to REQUIRE_TABLE_TOKEN=true is justified by token_present=false having been
      // zero for 48h, so every acceptance has to be visible in ops and not only in SQL. The
      // token itself is never logged — there is none on this path.
      Sentry.captureMessage('public order accepted WITHOUT a table token (rollout window)', {
        level: 'warning',
        tags: { area: 'public-order', token_present: 'false' },
        extra: { projectSlug },
      });
    }

    const supabase = createAdminClient();

    // 1+2. Store, subscription and table, in ONE barrier. These three reads
    // depend only on projectSlug and the token, and used to cost three sequential
    // round trips (~200 ms each from Bahrain) before a single price was read.
    // The token only ever enters the SECURITY DEFINER RPC — never this process.
    // A signed storefront link (`s.…`) is the one exception: it is verified here with HMAC
    // and resolved to its table after this barrier (lib/table-token-resolve.ts).
    const signedToken = !isPickup && isSignedTableToken(tableToken);
    const [availableRes, projectRes, resolvedRes] = await Promise.all([
      supabase.rpc('is_project_publicly_available', { p_slug: projectSlug }),
      supabase.from('projects').select('id, currency, is_accepting_orders, opening_hours').eq('slug', projectSlug).single(),
      isPickup || signedToken
        ? Promise.resolve({ data: null })
        : supabase.rpc('resolve_table_by_token', {
            p_project_slug: projectSlug,
            p_table_token: tableToken,
          }),
    ]);

    const project = projectRes.data;
    if (!availableRes.data || projectRes.error || !project) {
      return NextResponse.json({ error: 'المتجر غير متاح' }, { status: 404 });
    }

    // Closed for orders, open for browsing. `is_project_publicly_available`
    // deliberately ignores this flag: the POS uses that same RPC, and a shop
    // that stopped taking QR orders still rings walk-ins at the counter.
    if (project.is_accepting_orders === false) {
      return NextResponse.json(
        { error: 'المتجر مسكّر الحين — تقدر تتصفح القائمة' },
        { status: 409 }
      );
    }

    // PROD-02a: outside the shop's opening hours ordering is closed for BOTH the
    // table QR flow and the pickup flow — the menu stays browsable. POS does not
    // come through here. A store with no hours configured is always open.
    const openingHours = parseOpeningHours(project.opening_hours);
    if (openingHours && !isOpenAt(openingHours, new Date())) {
      return NextResponse.json(
        { error: 'المتجر مغلق حاليًا حسب ساعات العمل — تقدر تتصفح القائمة' },
        { status: 409 }
      );
    }

    // The resolver returns the table's slug too, so the old extra `tables`
    // SELECT (a fourth barrier) is gone.
    const resolvedTable = (signedToken
      ? await resolveSignedTable(supabase, tableToken, project.id, projectSlug, tableSlug ?? '')
      : resolvedRes.data) as { id: string; number: number; slug: string } | null;

    let tableId: string | null = resolvedTable?.id ?? null;
    let tableNumber: number | null = resolvedTable?.number ?? null;

    // The token identifies a table on its own, so the SLUG in the path is
    // decoration: `/menu/table-9?k=<table 1's token>` silently ordered to table 1
    // while the customer read «طاولة 9». A printed QR always carries a matching
    // pair, so a mismatch is a hand-edited URL: 404.
    if (!isPickup && resolvedTable && resolvedTable.slug !== tableSlug) {
      return NextResponse.json(
        { error: 'الطاولة غير موجودة أو رمز الطاولة غير صالح' },
        { status: 404 }
      );
    }

    // Rollout window (REQUIRE_TABLE_TOKEN off → tableToken === ''): a tokenless order is
    // still accepted, so identity falls back to the slug. That lookup involves no secret at
    // all. When a token IS present the RPC above is the only path — a wrong or foreign token
    // never reaches this fallback and 404s.
    if (!isPickup && tableToken === '' && !tableId) {
      const { data: bySlug } = await supabase
        .from('tables')
        .select('id, number')
        .eq('slug', tableSlug ?? '')
        .eq('project_id', project.id)
        .eq('is_active', true)
        .maybeSingle();
      if (bySlug) {
        tableId = bySlug.id;
        tableNumber = bySlug.number;
      }
    }

    if (!isPickup && !tableId) {
      return NextResponse.json(
        { error: 'الطاولة غير موجودة أو رمز الطاولة غير صالح' },
        { status: 404 }
      );
    }

    // 3. Server-side pricing + insert (core security)
    // The customer's name is REQUIRED (owner decision 2026-12-05) and is checked
    // here — after the store, subscription and table-token gates — so a missing
    // name never hides «المتجر موقوف» or a 404. The kitchen calls an order by its
    // name; an anonymous ticket is one nobody can hand over — and on a shared
    // table it is the name that says whose bill is whose (owner, 2026-12-30).
    if (!guestLabel) {
      return NextResponse.json({ error: 'الاسم مطلوب' }, { status: 400 });
    }

    // 4. Car pickup (PROD-02b): the phone is REQUIRED on this path — staff have to
    //    reach the car, and the name alone is not enough in a parking lot. It is
    //    checked here (after the store/table gates) for the same reason as the name:
    //    a closed store must still answer 409 before a validation error. The plate,
    //    the description and the payment preference are optional.
    let guestPhone: string | null = null;
    let carPlate: string | null = null;
    let carDescription: string | null = null;
    let paymentPreference: string | null = null;
    if (isPickup) {
      guestPhone = normalisePhone(body.guestPhone);
      if (!guestPhone) {
        return NextResponse.json({ error: 'رقم الجوال مطلوب لطلب السيارة' }, { status: 400 });
      }
      if (body.paymentPreference !== undefined && body.paymentPreference !== null && body.paymentPreference !== '') {
        paymentPreference = normalisePaymentPreference(body.paymentPreference);
        if (!paymentPreference) {
          return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
        }
      }
      carPlate = normalisePlate(body.carPlate);
      carDescription = normaliseCarDescription(body.carDescription);
    }

    const result = await createSecureOrder(supabase, {
      projectId: project.id,
      currency: project.currency,
      tableId: isPickup ? null : tableId,
      type: isPickup ? 'walkin' : 'dinein',
      items,
      notes: body.notes,
      clientRequestId: idempotencyKey,
      guestId,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    // Guest identity (optional). A device-scoped id groups one customer's orders at
    // a shared table so their bill stays separate; the label is the name staff see on
    // the ticket. Attached AFTER the RPC (best-effort, the same pattern as POS
    // payment_method) so a failure here never fails an order. The guest total is then
    // summed from the live session the trigger just attached the order to.
    let guestTotal: number | null = null;
    const replayedOrder = result.order.replayed === true;

    // H5 (audit 2026-11-30): three fixes in one block.
    //  (a) A label without an id (private mode blocks localStorage, so the client has no
    //      guestId) used to be dropped entirely — the ticket lost the name. Attach whichever
    //      of the two fields is present.
    //  (b) The write ran BEFORE the replay check, so an idempotent retry with a different
    //      label overwrote the identity of the order the customer already had. Only a fresh
    //      order is stamped now.
    //  (c) The total is summed in float and returned raw — 0.1+0.2 came back as
    //      0.30000000000000004 in the JSON. Round it with the same helper the pricing uses.
    if (!replayedOrder && (guestId || guestLabel)) {
      const guestFields: { guest_id?: string; guest_label?: string } = {};
      if (guestId) guestFields.guest_id = guestId;
      if (guestLabel) guestFields.guest_label = guestLabel;
      const { data: attached, error: attachErr } = await supabase
        .from('orders')
        .update(guestFields)
        .eq('id', result.order.id)
        .select('session_id')
        .maybeSingle();
      if (attachErr) {
        console.warn('[order] failed to attach guest identity', attachErr);
        Sentry.captureException(attachErr, { tags: { area: 'public-order-guest' } });
      }
      if (attached?.session_id && guestId) {
        const { data: guestRows } = await supabase
          .from('orders')
          .select('total_amount')
          .eq('session_id', attached.session_id)
          .eq('guest_id', guestId)
          .is('service_type', null)
          .neq('status', 'cancelled');
        const sum = (guestRows ?? []).reduce((s, o) => s + Number(o.total_amount ?? 0), 0);
        guestTotal = money(sum, currencyDecimals(project.currency));
      }
    }

    // Car-pickup fields (PROD-02b): stamped on the fresh order only, best-effort
    // exactly like the guest identity above — a failed stamp must never lose an
    // order the kitchen already accepted.
    if (!replayedOrder && isPickup && (guestPhone || carPlate || carDescription || paymentPreference)) {
      const pickupFields: {
        guest_phone?: string;
        car_plate?: string;
        car_description?: string;
        payment_preference?: string;
      } = {};
      if (guestPhone) pickupFields.guest_phone = guestPhone;
      if (carPlate) pickupFields.car_plate = carPlate;
      if (carDescription) pickupFields.car_description = carDescription;
      if (paymentPreference) pickupFields.payment_preference = paymentPreference;
      const { error: pickupErr } = await supabase
        .from('orders')
        .update(pickupFields)
        .eq('id', result.order.id);
      if (pickupErr) {
        console.warn('[order] failed to attach car-pickup fields', pickupErr);
        Sentry.captureException(pickupErr, { tags: { area: 'public-order-car' } });
      }
    }

    // A replay returns the order the customer already has. Tell them so (the
    // success screen shows the SAME order number instead of a confusing new
    // one) and skip every side effect below — re-firing push/Telegram would
    // make the kitchen prepare the same plate twice, which is the exact
    // symptom idempotency exists to remove.
    if (result.order.replayed) {
      // The attach block above is skipped for a replay (it only stamps a NEW
      // order), so guestTotal was provably null in exactly the case the success
      // screen needs it: the service worker replaying a queued order.
      if (!guestTotal && guestId) {
        const { data: replayRow } = await supabase
          .from('orders')
          .select('session_id')
          .eq('id', result.order.id)
          .maybeSingle();
        if (replayRow?.session_id) {
          const { data: guestRows } = await supabase
            .from('orders')
            .select('total_amount')
            .eq('session_id', replayRow.session_id)
            .eq('guest_id', guestId)
            .is('service_type', null)
            .neq('status', 'cancelled');
          const sum = (guestRows ?? []).reduce((s, o) => s + Number(o.total_amount ?? 0), 0);
          guestTotal = money(sum, currencyDecimals(project.currency));
        }
      }
      return NextResponse.json({
        replayed: true,
        guestTotal,
        order: {
          id: result.order.id,
          status: result.order.status,
          totalAmount: result.order.totalAmount,
          orderNumber: result.order.orderNumber,
        },
      });
    }

    // Post-create side effects (audit, push, telegram) run AFTER the response
    // via after() — the customer sees the confirmation immediately instead
    // of waiting for external push/telegram HTTP calls. after() is guaranteed
    // on Vercel (fire-and-forget gets frozen). Order already created above.
    // Rollout telemetry (audit T2 #1): how many real orders still arrive without a token.
    // This is the number that justifies flipping REQUIRE_TABLE_TOKEN to true — and the only
    // evidence that a printed QR sheet somewhere still needs reprinting.
    if (tableToken === '' && process.env.ORDERS_TOKEN_TELEMETRY !== 'false') {
      Sentry.captureMessage('[order] tokenless order accepted (rollout window)', {
        level: 'warning',
        tags: { projectSlug, tableSlug },
      });
    }

    after(async () => {
      await Promise.all([
        // Phase 3: Audit log
        (async () => {
          const { error: auditErr } = await supabase.from('order_audit_logs').insert({
            order_id: result.order.id,
            project_id: project.id,
            event: 'created',
            new_status: result.order.status,
            metadata: { type: isPickup ? 'pickup' : 'dinein', item_count: items?.length || 0, token_present: tableToken !== '' },
          });
          if (auditErr) {
            console.warn('[Audit] Failed to write order audit log', auditErr);
            // 1.9: an audit write failure is a compliance-relevant silent
            // failure — alert (Sentry no-ops without a DSN, never throws).
            Sentry.captureException(auditErr);
          }
        })(),

        // Push notification to all staff
        sendPushToProject(project.id, {
          title: '🔔 طلب جديد',
          body: `طلب #${result.order.orderNumber} من القائمة — ${formatMoney(
            result.order.totalAmount,
            project.currency
          )}`,
          url: `/dashboard/kitchen?order=${result.order.id}`,
          tag: `order-${result.order.id}`,
        }).catch(() => {}),

        // Telegram alert — free, reliable (works app-closed).
        sendTelegramAlert(project.id, {
          orderNumber: result.order.orderNumber,
          totalText: formatMoney(result.order.totalAmount, project.currency),
          ...(tableNumber !== null ? { tableNumber } : {}),
        }).catch(() => {}),
      ]);
    });

    return NextResponse.json({
      guestTotal,
      order: {
        id: result.order.id,
        status: result.order.status,
        totalAmount: result.order.totalAmount,
        orderNumber: result.order.orderNumber,
      },
    });
  } catch (err) {
    console.error('Public order API error:', err);
    Sentry.captureException(err);
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
