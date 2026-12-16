import * as Sentry from '@sentry/nextjs';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/lib/database.types';
import type { OrderItemOption, OrderStatus, OrderType, ProductOptionGroup, PublicOrderItemInput } from '@/lib/types';
import { validateOptionSelection, selectedChoices } from '@/lib/product-options';
import { money, currencyDecimals } from '@/lib/utils';
import { remainingStock } from '@/lib/product-stock';

type AdminClient = SupabaseClient<Database>;

/**
 * How far back the content-based duplicate guard looks. Long enough to cover a
 * customer who re-submits after an error / refresh, short enough that a guest
 * deliberately ordering the same thing again later is not swallowed.
 */
const DUPLICATE_WINDOW_MS = 60_000;

type DuplicateCandidate = {
  id: string;
  status: string;
  total_amount: number;
  order_number: number;
  order_items:
    | Array<{
        product_id: string;
        quantity: number;
        notes: string | null;
        addons: Array<{ id?: string | null }> | null;
      }>
    | null;
};

export type ValidatedOrderLine = {
  product_id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  addons: OrderItemOption[];
  notes: string | null;
};

/**
 * Canonical content signature of a cart: product, quantity, notes and the SET
 * of chosen option ids — everything that makes two orders «the same plate».
 * Prices are excluded on purpose: they are re-derived from live rows anyway.
 */
export function orderContentSignature(
  lines: Array<{
    product_id: string;
    quantity: number;
    notes?: string | null;
    addons?: Array<{ id?: string | null }> | null;
  }>
): string {
  return lines
    .map((line) => {
      const addonIds = (line.addons ?? [])
        .map((a) => String(a?.id ?? ''))
        .filter(Boolean)
        .sort()
        .join(',');
      return `${line.product_id}|${line.quantity}|${(line.notes ?? '').trim()}|${addonIds}`;
    })
    .sort()
    .join(';');
}

export type CreateOrderResult =
  | {
      ok: true;
      order: {
        id: string;
        status: string;
        totalAmount: number;
        orderNumber: number;
        /**
         * True when the idempotency key had already been used, so the RPC
         * returned the EXISTING order instead of creating a second one
         * (migration 0014). The caller must skip side effects (audit, push,
         * Telegram) in that case — the customer was already notified the first
         * time, and a replay must not re-notify the merchant.
         */
        replayed: boolean;
      };
    }
  | { ok: false; error: string; status: number };

/**
 * Shared server-side order creation:
 * - Re-validates project + optional table
 * - Fetches real product/addon prices
 * - Recalculates total_amount
 * - Inserts order + order_items
 *
 * Used by public order API and POS.
 */
export async function createSecureOrder(
  supabase: AdminClient,
  params: {
    projectId: string;
    currency?: string;
    tableId: string | null;
    type: OrderType;
    items: PublicOrderItemInput[];
    notes?: string | null;
    /** Authenticated staff id — passed to the RPCs so the DB-side
     * membership guard can verify the caller. Omit for the anonymous
     * public-order path (route-level validation applies there). */
    callerUserId?: string;
    /**
     * Device-scoped guest identity. When present, a recent identical cart from
     * the same guest at the same table is treated as a retry whose idempotency
     * key was lost (refresh / second tab / second browser) and the original
     * order is returned instead of creating a duplicate.
     */
    guestId?: string | null;
    /**
     * Idempotency key (migration 0014). When the SAME key is seen twice for
     * this project the RPC returns the original order instead of creating a
     * second one, which is what makes the offline-retry path safe. Omit for
     * internal calls (POS/waiter/bill) — NULL is excluded from the unique
     * index, so those are never constrained.
     */
    clientRequestId?: string | null;
    /**
     * Initial order status. POS sales are completed on the spot and pass
     * 'delivered' (they must not reach the kitchen board); the public menu
     * leaves it 'pending' so the kitchen picks it up.
     */
    initialStatus?: OrderStatus;
  }
): Promise<CreateOrderResult> {
  const { projectId, currency, tableId, type, items, notes, callerUserId, clientRequestId, initialStatus, guestId } =
    params;
  // Server-side rounding per the project's currency (BHD=3, SAR/AED/QAR=2…)
  const decimals = currencyDecimals(currency ?? 'BHD');

  if (!items.length) {
    return { ok: false, error: 'السلة فارغة', status: 400 };
  }

  if (items.length > 50) {
    return { ok: false, error: 'عدد الأصناف كبير جداً', status: 400 };
  }

  // Order-level notes share the menu's 500-char limit (item notes: 200).
  // Guard the type first — a numeric/object notes value would throw inside
  // .trim()/.length and surface as a 500 instead of a clean 400.
  const orderNotes = typeof notes === 'string' ? notes : '';
  if (orderNotes.length > 500) {
    return { ok: false, error: 'ملاحظات الطلب طويلة جداً (الحد 500 حرف)', status: 400 };
  }

  const validated: ValidatedOrderLine[] = [];
  let totalAmount = 0;

  // ── Bulk pre-fetch (latency fix) ─────────────────────────────────────
  // The old per-item loop fired 2 sequential queries PER line (product
  // fetch + addons fetch) — a 3-item order = 6 round-trips ≈ 1.5s of pure
  // query time (each ~250ms Vercel→Supabase). Fetch ALL products and ALL
  // addons in two parallel queries instead, then resolve lines in memory.
  const productIds = [...new Set(items.map((i) => String(i.productId).trim()))];

  // Option groups are fetched for EVERY requested product (not just the ids the
  // customer sent), because the group rules — min_select / max_select — can only
  // be enforced with the whole group in hand. The RPC re-validates all of this
  // authoritatively; this pass exists to answer with a readable message.
  const [productsRes, groupsRes] = await Promise.all([
    supabase
      .from('products')
      .select('id, name, price, is_available, stock, project_id')
      .in('id', productIds)
      .eq('project_id', projectId),
    productIds.length > 0
      ? supabase
          .from('option_groups')
          .select(
            'id, product_id, name, min_select, max_select, sort_order, option_choices(id, name, price, is_available, sort_order)'
          )
          .in('product_id', productIds)
          .order('sort_order', { ascending: true })
      : Promise.resolve({ data: [] as never[] }),
  ]);
  const productsById = new Map((productsRes.data ?? []).map((p) => [p.id, p]));
  // Group the option groups by product so each line validates against its own.
  const groupsByProduct = new Map<string, ProductOptionGroup[]>();
  for (const g of (groupsRes.data ?? []) as unknown as ProductOptionGroup[]) {
    const list = groupsByProduct.get(g.product_id) ?? [];
    list.push(g);
    groupsByProduct.set(g.product_id, list);
  }

  for (const item of items) {
    const quantity = Number(item.quantity);
    // Require a positive integer quantity (reject 1.5, NaN, etc.)
    if (
      !item.productId ||
      !Number.isFinite(quantity) ||
      !Number.isInteger(quantity) ||
      quantity <= 0
    ) {
      return { ok: false, error: 'بيانات صنف غير صالحة', status: 400 };
    }
    if (quantity > 99) {
      return { ok: false, error: 'الكمية غير مسموحة', status: 400 };
    }

    // Additional input hardening (Phase 1) — type-guard item notes too
    const itemNotes = typeof item.notes === 'string' ? item.notes : '';
    if (itemNotes.length > 200) {
      return { ok: false, error: 'ملاحظات الصنف طويلة جداً (الحد 200 حرف)', status: 400 };
    }

    const product = productsById.get(String(item.productId).trim());

    if (!product) {
      // The line points at a row this store no longer has (deleted product, or a
      // stale tab from before a menu edit). Say "refresh", not "unavailable".
      return {
        ok: false,
        error: 'أحد الأصناف لم يعد في القائمة — حدّث الصفحة وأعد المحاولة',
        status: 409,
      };
    }
    if (!product.is_available) {
      // NAME THE ITEM. A cart keeps its lines across a merchant edit, so a
      // sold-out product sits silently in the cart while the customer orders
      // something else; checkout then failed with «منتج غير متاح» and blamed
      // the wrong product (support case 2026-12-07: كستر sold out, the customer
      // was ordering شاي and could not tell which line was the problem).
      return {
        ok: false,
        error: `الصنف «${product.name}» غير متوفر الآن — احذفه من السلة وأعد الإرسال`,
        status: 409,
      };
    }

    // Stock (migration 0018). The DB is authoritative — it decrements under a
    // row lock inside the transaction — but rejecting here gives the customer
    // a clear message instead of a generic failure, and keeps the menu's own
    // quantity cap in agreement with the server. Untracked (null) = unlimited.
    const left = remainingStock(product);
    if (left !== null && left < quantity) {
      return {
        ok: false,
        error:
          left <= 0
            ? `الصنف «${product.name}» خلص — احذفه من السلة`
            : `الكمية المطلوبة من «${product.name}» أكثر من المتوفر (${left})`,
        status: 409,
      };
    }

    // One id per choice. A repeated id (two taps that both made the array) made
    // the picker count it twice while the RPC counted it once, so the line total
    // shown and the total charged disagreed. Deduped here, at the only place the
    // client's selection becomes money.
    const optionIdsForLine = Array.isArray(item.optionIds)
      ? [...new Set(item.optionIds.map((a) => String(a).trim()))]
      : [];
    const lineGroups = groupsByProduct.get(product.id) ?? [];

    // Same rules the RPC enforces, from the same module, so the UI and the
    // server can never disagree about required/min/max.
    const violation = validateOptionSelection(lineGroups, optionIdsForLine);
    if (violation) {
      return { ok: false, error: violation.message, status: 400 };
    }

    const optionDetails: OrderItemOption[] = [];
    let optionTotal = 0;
    for (const choice of selectedChoices(lineGroups, optionIdsForLine)) {
      const price = money(Number(choice.price), decimals);
      optionTotal = money(optionTotal + price, decimals);
      optionDetails.push({ id: choice.id, name: choice.name, price });
    }

    const unitPrice = money(Number(product.price) + optionTotal, decimals);
    const lineTotal = money(unitPrice * quantity, decimals);
    totalAmount = money(totalAmount + lineTotal, decimals);

    validated.push({
      product_id: product.id,
      product_name: product.name,
      quantity,
      unit_price: unitPrice,
      addons: optionDetails,
      notes: itemNotes.trim() || null,
    });
  }

  // Content-based duplicate guard (2026-12-16). The idempotency key only
  // protects retries that carry the SAME key; a retry from a refreshed page, a
  // second tab or a second browser minted a new UUID and created a second
  // order for the same cart (estikana #49 and #52 were both cooked). If this
  // guest already has an identical cart at the same table inside the window,
  // return that order with replayed=true instead of inserting another one.
  if (guestId) {
    const since = new Date(Date.now() - DUPLICATE_WINDOW_MS).toISOString();
    const scoped = supabase
      .from('orders')
      .select('id, status, total_amount, order_number, order_items(product_id, quantity, notes, addons)')
      .eq('project_id', projectId)
      .eq('guest_id', guestId)
      .eq('type', type)
      .neq('status', 'cancelled')
      .gte('created_at', since);
    const tableScoped = tableId ? scoped.eq('table_id', tableId) : scoped.is('table_id', null);
    const { data: recent } = await tableScoped.order('created_at', { ascending: false }).limit(5);
    const signature = orderContentSignature(validated);
    const match = ((recent ?? []) as unknown as DuplicateCandidate[]).find(
      (row) =>
        Math.abs(Number(row.total_amount) - totalAmount) <= 0.0005 &&
        orderContentSignature(row.order_items ?? []) === signature
    );
    if (match) {
      return {
        ok: true,
        order: {
          id: match.id,
          status: match.status,
          totalAmount: money(Number(match.total_amount), decimals),
          orderNumber: Number(match.order_number),
          replayed: true,
        },
      };
    }
  }

  // One transactional RPC: order + order_items inserted atomically.
  // (The previous two-step insert had a crash window that could leave an
  // orphan order with no items — the manual delete rollback was best-effort.)
  //
  // The order number is NOT pre-allocated here any more. Passing 0 arms the
  // trg_orders_auto_number trigger, which allocates it INSIDE this
  // transaction — so the daily counter's business day and the row's
  // created_at are derived from one transaction timestamp (now() is
  // transaction-fixed) and can never disagree across midnight. A failed
  // create also no longer burns a counter slot.
  //
  // Prices/names/addons below are advisory: migration 0017 makes the RPC
  // recompute every line from LIVE product/addon rows (FOR SHARE) and take
  // the total from that recomputation, so a merchant edit between our read
  // and this insert is either serialised against the order or rejected as
  // sold out — never silently accepted at the stale price.
  const rpcArgs = {
    p_project_id: projectId,
    p_table_id: tableId ?? undefined,
    p_type: type,
    p_status: initialStatus ?? 'pending',
    p_total_amount: totalAmount,
    p_notes: orderNotes.trim() || undefined,
    p_order_number: 0,
    p_caller_user_id: callerUserId,
    p_client_request_id: clientRequestId ?? null,
    p_items: validated.map((line) => ({
      product_id: line.product_id,
      product_name: line.product_name,
      quantity: line.quantity,
      unit_price: line.unit_price,
      addons: line.addons as unknown as Json,
      notes: line.notes,
    })),
  };

  let { data: created, error: createErr } = await supabase.rpc(
    'create_order_transactional',
    rpcArgs
  );

  // A duplicate order NUMBER (23505) is a collision on the per-day sequence, not
  // a bad request — the customer saw this as a bare 500 «فشل إنشاء الطلب»
  // (audit 2026-10-22). The RPC is idempotent on p_client_request_id, so one
  // retry is safe: a replay returns the same order, a genuine second attempt
  // gets the next number.
  if (!created && (createErr as { code?: string } | null)?.code === '23505') {
    const retry = await supabase.rpc('create_order_transactional', rpcArgs);
    created = retry.data;
    createErr = retry.error;
  }

  if (createErr || !created) {
    const msg = createErr?.message ?? '';
    // Migration 0017 rejections — the item/addon went unavailable (or was
    // never ours) between the read above and the insert. A clean 409 tells
    // the customer to refresh the menu instead of charging them for
    // something the kitchen cannot make.
    if (msg.includes('ITEM_UNAVAILABLE')) {
      return { ok: false, error: 'أحد الأصناف لم يعد متوفراً — حدّث القائمة', status: 409 };
    }
    // Options (migration 20261006190000). The RPC re-checks the choice set and
    // the group rules under a row lock, so a merchant edit between our read and
    // the insert lands here — as a 409 telling the customer to refresh, not as a
    // charge for something the kitchen cannot make.
    if (msg.includes('OPTION_UNAVAILABLE')) {
      return { ok: false, error: 'أحد الخيارات لم يعد متوفراً — حدّث القائمة', status: 409 };
    }
    if (msg.includes('OPTION_SELECTION_INVALID')) {
      return { ok: false, error: 'اختيار الخيارات غير مكتمل — حدّث القائمة وأعد الاختيار', status: 409 };
    }
    // Stock ran out between our read and the insert (or another cart took the
    // last portions first). Same 409 family as the item-unavailable case.
    if (msg.includes('OUT_OF_STOCK')) {
      return { ok: false, error: 'الكمية المطلوبة أكثر من المتوفر — حدّث القائمة', status: 409 };
    }
    if (msg.includes('OUT_OF_INGREDIENT_STOCK')) {
      return { ok: false, error: 'مخزون أحد المكونات غير كافٍ — حدّث القائمة', status: 409 };
    }
    if (
      msg.includes('PRODUCT_NOT_FOUND') ||
      msg.includes('INVALID_LINE') ||
      msg.includes('EMPTY_CART')
    ) {
      return { ok: false, error: 'بيانات صنف غير صالحة', status: 400 };
    }
    // B-5: this path RETURNS a 500 to the route, so the route's own catch never sees it and an
    // unexpected order-creation failure produced a console line and nothing else — the worst
    // possible silent failure in this product. The known rejections above are handled marketing
    // wording; anything that reaches here is a real error and is reported.
    // A collision that survived the retry is a busy server, not a bad cart:
    // the customer can safely try again (idempotent) and should be told so.
    if ((createErr as { code?: string } | null)?.code === '23505') {
      console.error('Order create error (order_number collision after retry):', createErr);
      Sentry.captureException(createErr, { tags: { area: 'order-create', projectId } });
      return { ok: false, error: 'الخادم مشغول — أعد المحاولة بعد لحظة', status: 503 };
    }
    // A dead connection surfaces here as a fetch TypeError, and used to be
    // reported as «فشل إنشاء الطلب» — the same text as a real server fault.
    if (/fetch failed|failed to fetch|network|timeout/i.test(msg)) {
      return {
        ok: false,
        error: 'تعذّر الاتصال بالخادم — تحقّق من الشبكة وأعد المحاولة',
        status: 503,
      };
    }
    console.error('Order create error:', createErr);
    Sentry.captureException(createErr, { tags: { area: 'order-create', projectId } });
    return { ok: false, error: 'فشل إنشاء الطلب', status: 500 };
  }

  const createdOrder = created as {
    id: string;
    status: string;
    total_amount: number;
    order_number: number;
    // Present since migration 0014. Default to false so a response from an
    // older DB (migration not yet applied) can't be mistaken for a replay.
    replayed?: boolean;
  };

  return {
    ok: true,
    order: {
      id: createdOrder.id,
      status: createdOrder.status,
      totalAmount: money(Number(createdOrder.total_amount), decimals),
      orderNumber: Number(createdOrder.order_number),
      replayed: createdOrder.replayed === true,
    },
  };
}
