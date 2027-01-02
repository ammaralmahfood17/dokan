'use client';

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
// The picker only exists after a tap. Loading it with the menu would put a modal
// in the customer's first byte budget on a 3G phone.
const ProductPickerSheet = dynamic(
  () => import('@/components/menu/product-picker-sheet').then((m) => m.ProductPickerSheet),
  { ssr: false }
);
import Link from 'next/link';
import { Num } from '@/components/ui/money';
import { money, currencyDecimals, newClientRequestId } from '@/lib/utils';
import { orderKeyStorageName, readOrderKey, writeOrderKey, clearOrderKey } from '@/lib/order-key';
import { isSoldOut, maxOrderableQty } from '@/lib/product-stock';
import {
  availableChoices,
  selectedChoices,
  validateOptionSelection,
} from '@/lib/product-options';
import {
  addLine,
  buildPickedLine,
  buildQuickLine,
  cartItemCount,
  cartTotal,
  addUnits,
  categoriesWithProducts,
  changeQuantity,
  filterMenuProducts,
  groupByCategory,
  lastProductLineKey,
  needsPicker,
  productQtyInCart,
  qtyByProduct,
  removeLine,
  reorderLines,
  toggleOptionSelection,
  uncategorizedProducts,
} from '@/lib/menu-cart';
import { ORDER_STATUS_LABELS, type CartLine, type Category, type MyOrder, type MyOrderItem, type OrderStatus, type ProductOptionGroup, type ProductWithOptions, type Project, type Table } from '@/lib/types';
import { lightToast as toast } from '@/components/ui/light-toast';
// D2: extracted sections — bottom sheet + product row now live in
// src/components/menu/ (menu-client stays the orchestrator).
// FIX-C-003: الأسطح المستخرجة — cart + success state
// FIX-P-001: تحميل كسول للـ CartSheet (خارج الـ bundle الرئيسي — menu-client
// يبقى خفيفًا للعميل على اتصال ضعيف)
import dynamic from 'next/dynamic';
const CartSheet = dynamic(() => import('@/components/menu/cart-sheet').then((m) => m.CartSheet), {
  ssr: false,
});
// FIX-P-001 (continued): the order-done screen only exists after a successful order,
// so it is lazy-loaded too — it has no place in the customer's first byte budget.
const OrderSuccessState = dynamic(
  () => import('@/components/menu/order-success-state').then((m) => m.OrderSuccessState),
  { ssr: false }
);
// «طلباتي» is opened on demand; keep its list code out of the first byte.
const MyOrdersSheet = dynamic(
  () => import('@/components/menu/my-orders-sheet').then((m) => m.MyOrdersSheet),
  { ssr: false }
);
// «فاتورتك» appears only after the shop accepts a bill request, so its sheet has
// no business in the customer's first byte — same rule as the cart and success
// screens above.
const TableBillSheet = dynamic(
  () => import('@/components/menu/table-bill-sheet').then((m) => m.TableBillSheet),
  { ssr: false }
);
import { DokanCredit } from '@/components/brand/dokan-credit';
import { MenuHeader } from '@/components/menu/menu-header';
import { MenuCategoryPills } from '@/components/menu/menu-category-pills';
import { MenuProductArea } from '@/components/menu/menu-product-area';
import { MenuCartBar } from '@/components/menu/menu-cart-bar';

import { MenuProductRow, type MenuProduct } from '@/components/menu/product-card';
import type { BillSummary } from '@/lib/table-bill';
import { billRequestKey, recallBillRequest, rememberBillRequest } from '@/lib/bill-request-store';
// D7: offline indicator on the customer-facing menu (banner, not blocker).
import { OfflineBanner } from '@/components/ui/offline-banner';
import { isOpenAt, parseOpeningHours, todayHoursSummary } from '@/lib/opening-hours';
import { DEMO_PROJECT_SLUG, DEMO_TABLE_SLUG, DEMO_TABLE_TOKEN } from '@/lib/demo';
import {
  normaliseCarDescription,
  normalisePhone,
  normalisePlate,
} from '@/lib/car-pickup';

// stable identity: useSyncExternalStore re-subscribes when this function changes
const subscribeNever = () => () => {};
import {
  queuePendingOrder,
  readPendingOrders,
  registerPendingOrderSync,
  removePendingOrder,
  type PendingOrder,
  type PendingOrderPayload,
} from '@/lib/pending-orders';
import {
  PENDING_ORDER_EVENT,
  type PendingOrderSyncMessage,
} from '@/lib/pwa-events';

/** A cart is only valid for the visit that built it (see the restore effect). */
const CART_TTL_MS = 60 * 60 * 1000;

export function MenuClient({
  project,
  table,
  mode = 'dinein',
  requireToken,
  categories,
  products,
}: {
  project: Project;
  /** null on the pickup page: order ahead, no table and no QR token. */
  table: Table | null;
  /** `pickup` = collect at the counter; `dinein` = the QR table flow. */
  mode?: 'dinein' | 'pickup';
  /** Table scan token, read on the client from `#k=` (new sheets) or `?k=` (older sheets). */
  /** D3: the page no longer receives the token - it is read from the URL on the client instead. */
  requireToken: boolean;
  /**
   * Server-computed (audit T2 #1): true while ordering is allowed — either the URL's token
   * resolved to this table, or the server is still in the rollout window
   * (REQUIRE_TABLE_TOKEN unset). The client never reads the flag itself, so the UI and the
   * server enforcement can never disagree.
   */

  categories: Category[];
  products: ProductWithOptions[];
}) {
  const isPickup = mode === 'pickup';
  const tableSlug = table?.slug ?? 'pickup';
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  // PROD-02a — the queue estimate shown BEFORE ordering (same arithmetic as after).
  const [waitInfo, setWaitInfo] = useState<{ etaMinutes: number | null; busy: boolean; ahead: number } | null>(null);
  const [picker, setPicker] = useState<ProductWithOptions | null>(null);
  const [selectedOptions, setSelectedOptions] = useState<string[]>([]);
  const [itemNotes, setItemNotes] = useState('');
  const [pickerQty, setPickerQty] = useState(1);
  /** Non-null while the sheet is editing an existing line instead of adding one. */
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [orderNotes, setOrderNotes] = useState('');
  // Guest identity — a device-scoped id that groups one customer's orders at a
  // shared table so their bill stays separate. Minted once per device and read
  // from localStorage deferred a frame (not the effect body), so SSR and the
  // first client render agree — the same pattern as the cart restore.
  const [guestId, setGuestId] = useState('');
  const [guestLabel, setGuestLabel] = useState('');
  // PROD-02b — car pickup: phone is required, the plate/description are the staff's
  // way to find the car in the lot, and the preference is what the customer expects
  // to pay (it does not charge anything — money is still collected at the car).
  const [guestPhone, setGuestPhone] = useState('');
  const [carPlate, setCarPlate] = useState('');
  const [carDescription, setCarDescription] = useState('');
  const [paymentPreference, setPaymentPreference] = useState<'cash' | 'benefitpay'>('cash');
  // «طلبك الحالي» — the device's most recent order that is still open, shown as
  // a strip under the header so a customer who returns to the menu (a second
  // scan, a reload) sees its live state instead of hunting for the pager page.
  const [activeOrder, setActiveOrder] = useState<{
    id: string;
    orderNumber: number;
    status: OrderStatus;
  } | null>(null);
  // «أعد طلبك السابق» — the device's latest finished order (same my-orders
  // payload as the strip above), offered as a one-tap refill while the cart is empty.
  const [lastOrder, setLastOrder] = useState<MyOrder | null>(null);
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      try {
        // H5 (audit 2026-11-30): a corrupted/legacy value here is accepted by the client and
        // rejected by the API as a non-uuid, which turned every order into a permanent 400.
        // Regenerate instead of trusting whatever is stored.
        const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        let id = localStorage.getItem('dokan-guest-id');
        if (!id || !UUID_RE.test(id)) {
          id = crypto.randomUUID();
          localStorage.setItem('dokan-guest-id', id);
        }
        setGuestId(id);
        setGuestLabel(localStorage.getItem('dokan-guest-label') ?? '');
      } catch {
        // storage blocked — no persistent id, so orders still go through but are
        // not grouped to a guest (no name, no running bill). Graceful, not fatal.
      }
    });
    return () => cancelAnimationFrame(raf);
  }, []);
  const updateGuestLabel = useCallback((v: string) => {
    setGuestLabel(v);
    try {
      localStorage.setItem('dokan-guest-label', v);
    } catch {
      // privacy mode — the name is still sent with this order
    }
  }, []);
  const [submitting, setSubmitting] = useState(false);
  // D10: persistent order error with a retry button (toast alone vanishes
  // and the customer is left guessing what happened).
  const [orderError, setOrderError] = useState<string | null>(null);
  const [orderDone, setOrderDone] = useState<{
    id: string;
    totalAmount: number;
    orderNumber: number;
    guestTotal: number | null;
  } | null>(null);

  // Discover the open order once per device, then follow it on the cheap
  // order-status endpoint (600/min per IP) instead of re-listing my-orders.
  // `orderDone?.id` re-runs discovery when the customer leaves the success
  // screen («اطلب المزيد») or places a new order.
  useEffect(() => {
    if (!guestId) return;
    // Only a device that has ordered before has anything to show, and skipping
    // the call for first-time visitors keeps the busiest URL (the QR menu) free
    // of an API round-trip it cannot use.
    let ordered = false;
    try {
      ordered = localStorage.getItem('dokan-has-ordered') === '1';
    } catch {
      // storage blocked — no shortcut, no strip
    }
    if (!ordered) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const follow = async (orderId: string) => {
      try {
        const res = await fetch(
          `/api/public/order-status?orderId=${encodeURIComponent(orderId)}&projectSlug=${encodeURIComponent(project.slug)}`
        );
        if (!alive || !res.ok) return;
        const data = (await res.json()) as { status: OrderStatus };
        if (!alive) return;
        if (data.status === 'delivered' || data.status === 'cancelled') {
          setActiveOrder(null);
          return;
        }
        setActiveOrder((prev) =>
          prev && prev.id === orderId ? { ...prev, status: data.status } : prev
        );
        timer = setTimeout(() => void follow(orderId), 10_000);
      } catch {
        timer = setTimeout(() => void follow(orderId), 30_000);
      }
    };
    const discover = async () => {
      try {
        const res = await fetch(
          `/api/public/my-orders?projectSlug=${encodeURIComponent(project.slug)}&guestId=${encodeURIComponent(guestId)}`,
          { cache: 'no-store' }
        );
        if (!alive || !res.ok) return;
        const data = (await res.json()) as { orders?: MyOrder[] };
        if (!alive) return;
        const open = (data.orders ?? []).find(
          (o) => o.status === 'pending' || o.status === 'preparing' || o.status === 'ready'
        );
        if (open) {
          setActiveOrder({ id: open.id, orderNumber: open.order_number, status: open.status });
          timer = setTimeout(() => void follow(open.id), 10_000);
        }
        const past = (data.orders ?? []).find(
          (o) =>
            o.status !== 'cancelled' &&
            (o.order_items ?? []).length > 0 &&
            o.id !== open?.id
        );
        setLastOrder(past ?? null);
      } catch {
        // offline / transient — the strip simply stays hidden
      }
    };
    void discover();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [guestId, project.slug, orderDone?.id]);
  const [activeCategory, setActiveCategory] = useState<string | 'all'>('all');
  const [busyAction, setBusyAction] = useState<'waiter' | 'bill' | null>(null);
  // UX-6: snapshot of the last placed cart — powers «كرر الطلب» on the
  // success screen (re-fill the same lines, customer just hits send again).
  const [lastCart, setLastCart] = useState<CartLine[] | null>(null);
  // Idempotency key for the checkout attempt in flight (migration 0014). Lives
  // in a ref, NOT state: it must survive re-renders without ever appearing in
  // the UI, and it must stay identical across the button retry AND the
  // offline-queue replay. Reset to null once the order is confirmed.
  const orderKeyRef = useRef<string | null>(null);
  // The key must outlive this mount: a refresh or a second tab used to mint a
  // new one and order the same plate twice (see lib/order-key.ts).
  const orderKeyStorage = orderKeyStorageName(project.slug, tableSlug);
  const queuedCartRef = useRef<CartLine[] | null>(null);
  // An order restored from IndexedDB that has not been confirmed yet. While it
  // exists it owns the next submission: resolving it first is what stops a page
  // reload from minting a second key and a second order.
  const [queuedOrder, setQueuedOrder] = useState<PendingOrder | null>(null);
  const [lastAddedKey, setLastAddedKey] = useState<string | null>(null);
  const lastAddedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Service-request status polling: after «طلب موظف / طلب فاتورة» the menu asks
  // the server every few seconds whether the staff resolved it, so the customer
  // sees «الموظف قادم» instead of waiting blind.
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The bill the shop ACCEPTED. Null until a staff member approves the request:
  // the customer asks, the shop answers, and only then does this exist.
  const [tableBill, setTableBill] = useState<
    (BillSummary & { currency: string; tableNumber: number | null; iban: string | null }) | null
  >(null);
  const [billOpen, setBillOpen] = useState(false);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, []);

  // A reload — or the phone locking and the tab reloading itself — must not lose
  // the bill the shop already accepted. The request id is remembered per table,
  // and the poll that follows a fresh «طلب فاتورة» is reused to pick the bill up.
  useEffect(() => {
    const id = recallBillRequest(billRequestKey(project.slug, tableSlug));
    if (!id) return;
    const start = window.setTimeout(() => pollServiceRequest(id, 'bill'), 0);
    return () => window.clearTimeout(start);
    // pollServiceRequest is a per-render closure over refs; re-running this effect
    // on every render would restart the poll loop forever.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.slug, tableSlug]);
  // بحث في المنتجات (فقط للمنيو الكبير — 12+ منتج)
  const [menuQuery, setMenuQuery] = useState('');
  // تبديل لغة العرض: عربي / English (يستخدم name_en عندما متاح)
  // FIX-I-003: حفظ تفضيل اللغة في localStorage (لا يضيع عند refresh)
  //
  // The FIRST render must match the server's Arabic HTML: reading the stored
  // preference inside this initializer made a returning English customer hydrate
  // English product names into Arabic markup (React #418 throws the server HTML
  // away). Start at 'ar' and apply the preference one frame later, the same
  // deferred pattern the guest id uses below.
  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  // Same trap the cart had: the persist effect below runs in the SAME commit with
  // the initial 'ar', so it wrote «ar» to storage before the deferred read could
  // see the stored preference — a returning English customer was reset to Arabic
  // on every mount. The flag makes the persist wait for the restore.
  const langRestoredRef = useRef(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      let stored: 'ar' | 'en' = 'ar';
      try {
        stored = localStorage.getItem('dokan-lang') === 'en' ? 'en' : 'ar';
      } catch {
        // Safari private mode / blocked storage throws on getItem.
      }
      setLang(stored);
      document.documentElement.lang = stored;
      langRestoredRef.current = true;
    });
    return () => cancelAnimationFrame(raf);
  }, []);
  useEffect(() => {
    if (!langRestoredRef.current) return;
    try {
      localStorage.setItem('dokan-lang', lang);
    } catch {
      // privacy mode — تجاهل بصمت
    }
    document.documentElement.lang = lang;
  }, [lang]);

  // D3: the table token travels in the URL the QR encodes (`?k=…`) and is read HERE, on the client,
  // so the server-rendered HTML is identical for every visitor and therefore cacheable. The token is
  // a UI gate only - `/api/public/order` resolves it through the SECURITY DEFINER function and is the
  // real boundary. `requireToken` is the rollout flag, constant for every visitor.
  // Read the browser URL without a setState-in-effect (this repo's react-hooks rule rejects that,
  // correctly: it costs a cascading render). useSyncExternalStore is the supported way to read a
  // client-only value with a distinct server snapshot.
  const scannedToken = useSyncExternalStore(
    subscribeNever,
    () => {
      try {
        // New sheets put the token in the fragment (`#k=`, never sent upstream); sheets
        // printed before 2026-10-18 still use the query.
        const fromQuery = new URLSearchParams(window.location.search).get('k');
        if (fromQuery) return fromQuery;
        return new URLSearchParams(window.location.hash.replace(/^#/, '')).get('k') ?? '';
      } catch {
        return '';
      }
    },
    () => ''
  );
  // F2 (critique 2027-01-02): the public demo store was orderable only from the landing link's
  // `#k=` fragment — its own URL browsed and filled a cart that could never be sent. The demo's
  // token is already public (that CTA carries it), so its menu falls back to it. This runs on
  // the client only, so the cached HTML stays identical for every visitor (D3).
  const tableToken =
    scannedToken ||
    (project.slug === DEMO_PROJECT_SLUG && tableSlug === DEMO_TABLE_SLUG ? DEMO_TABLE_TOKEN : '');
  // Two independent gates: the merchant closed the shop (browsable, not
  // orderable), and this visitor has a scanned table token.
  const acceptingOrders = project.is_accepting_orders !== false;
  // PROD-02a: the shop's clock (Asia/Bahrain) can close ordering while the menu stays
  // browsable. Computed on the client because the menu HTML is cached; the API
  // (/api/public/order) is the enforcement, this is the message.
  const openingHours = useMemo(() => parseOpeningHours(project.opening_hours), [project.opening_hours]);
  const openByHours = openingHours ? isOpenAt(openingHours, new Date()) : true;
  const hoursSummary = openingHours ? todayHoursSummary(openingHours, new Date()) : null;
  const orderingOpen = acceptingOrders && openByHours;
  const orderingEnabled = orderingOpen && (isPickup || !requireToken || Boolean(tableToken));
  // One cause, one message: the cart used to blame the QR for a closed shop (critique
  // 2027-01-02, F3).
  const blockedReason: 'closed' | 'hours' | 'noToken' | null = !orderingEnabled
    ? !acceptingOrders
      ? 'closed'
      : !openByHours
        ? 'hours'
        : 'noToken'
    : null;
  useEffect(() => {
    if (!orderingOpen) return;
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch(
          `/api/public/wait-estimate?projectSlug=${encodeURIComponent(project.slug)}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as { etaMinutes: number | null; busy: boolean; ahead: number };
        if (alive) setWaitInfo(data);
      } catch {
        /* the estimate is a courtesy — the menu still works without it */
      }
    };
    void load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [orderingOpen, project.slug]);
  // The server snapshot above is '' for every visitor, so `orderingEnabled` is
  // false during SSR — which baked «امسح رمز الطاولة» into the cached HTML for
  // customers who HAD scanned, until hydration replaced it. The scan banner is
  // client-only; the closed banner is not (it comes from a server prop).
  const clientReady = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false
  );

  const displayName = useCallback(
    (p: ProductWithOptions) =>
      lang === 'en' && p.name_en ? p.name_en : p.name,
    [lang]
  );

  // Cleanup lastAddedTimer on unmount
  useEffect(() => {
    return () => {
      if (lastAddedTimer.current) clearTimeout(lastAddedTimer.current);
    };
  }, []);

  useEffect(() => {
    const handlePendingOrder = (event: Event) => {
      const message = (event as CustomEvent<PendingOrderSyncMessage>).detail;
      if (!message || message.id !== orderKeyRef.current) return;

      if (message.type === 'PENDING_ORDER_FAILED') {
        setOrderError(message.error);
        return;
      }
      if (!message.order) {
        setOrderError('تم إرسال الطلب، لكن تعذّر تحميل تفاصيل التأكيد');
        return;
      }

      if (queuedCartRef.current) setLastCart(queuedCartRef.current);
      orderKeyRef.current = null;
      clearOrderKey(orderKeyStorage);
      queuedCartRef.current = null;
      setOrderError(null);
      setOrderDone({
        id: message.order.id,
        totalAmount: message.order.totalAmount,
        orderNumber: message.order.orderNumber,
        // Offline replay does not recompute the guest total — the next online
        // order will show it.
        guestTotal: null,
      });
      setCart([]);
      setCartOpen(false);
      setOrderNotes('');
      setItemNotes('');
    };

    window.addEventListener(PENDING_ORDER_EVENT, handlePendingOrder);
    return () => window.removeEventListener(PENDING_ORDER_EVENT, handlePendingOrder);
  }, [orderKeyStorage]);

  /** One success transition, shared by the live submit and the queued replay. */
  function applyOrderSuccess(
    order: { id: string; totalAmount: number; orderNumber: number },
    guestTotal: number | null,
    orderedCart: CartLine[] | null
  ) {
    if (orderedCart) setLastCart(orderedCart);
    try {
      localStorage.setItem('dokan-has-ordered', '1');
    } catch {
      // storage blocked — the shortcut just won't appear next visit
    }
    // No permission prompt here: it fired mid-transition on the customer's most
    // reassuring moment (critique 2027-01-02, F7). The success screen's «نناديك لما
    // يجهز» button is the gesture-based ask.
    orderKeyRef.current = null;
    clearOrderKey(orderKeyStorage);
    queuedCartRef.current = null;
    setQueuedOrder(null);
    setOrderError(null);
    setOrderDone({
      id: order.id,
      totalAmount: order.totalAmount,
      orderNumber: order.orderNumber,
      guestTotal,
    });
    setCart([]);
    setCartOpen(false);
    setOrderNotes('');
    setItemNotes('');
  }

  /**
   * Send a queued payload with ITS OWN key. The server treats (project, key) as
   * idempotent, so if the earlier attempt actually landed this returns that order
   * instead of creating a second one.
   */
  async function submitQueued(pending: PendingOrder) {
    setSubmitting(true);
    try {
      const res = await fetch('/api/public/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pending.payload),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        guestTotal?: number | null;
        order?: { id: string; status: string; totalAmount: number; orderNumber: number };
      } | null;
      if (res.ok && data?.order) {
        await removePendingOrder(pending.id).catch(() => {});
        applyOrderSuccess(data.order, data.guestTotal ?? null, queuedCartRef.current);
        return;
      }
      // 429 is the rate limiter — the record must survive it (the cap resets in
      // under a minute). Any other 4xx is a verdict: this order will never be
      // accepted, so drop it and let the customer fix the cart.
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        await removePendingOrder(pending.id).catch(() => {});
        orderKeyRef.current = null;
        clearOrderKey(orderKeyStorage);
        setQueuedOrder(null);
        setOrderError(data?.error || 'تعذّر إرسال طلبك المؤجل');
        return;
      }
      setOrderError('طلبك محفوظ — سيُرسل تلقائياً عند عودة الاتصال');
    } catch {
      setOrderError('طلبك محفوظ — سيُرسل تلقائياً عند عودة الاتصال');
    } finally {
      setSubmitting(false);
    }
  }

  // Reload-after-failure used to be a duplicate-order hole: the idempotency key
  // lived in memory only, so a remount minted a fresh one while the unconfirmed
  // order waited in IndexedDB. Read the queue first and replay it with the key
  // it was stored under. If nothing is queued (an error response, not a thrown
  // fetch, leaves no IndexedDB record) the key persisted in localStorage still
  // restores the attempt — so a refresh after a 429/503 reuses it instead of
  // ordering the same plate again.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const queued = await readPendingOrders().catch(() => []);
      if (cancelled) return;
      const mine = queued.find(
        (q) => q.payload.projectSlug === project.slug && q.payload.tableSlug === tableSlug
      );
      if (!mine) {
        orderKeyRef.current = readOrderKey(orderKeyStorage);
        return;
      }
      orderKeyRef.current = mine.id;
      writeOrderKey(orderKeyStorage, mine.id);
      setQueuedOrder(mine);
      if (navigator.onLine) {
        void submitQueued(mine);
      } else {
        setOrderError('طلبك محفوظ — سيُرسل تلقائياً عند عودة الاتصال');
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.slug, tableSlug]);

  // Another tab minted or consumed the key: follow it, so both tabs submit the
  // same attempt instead of one of them creating a second order.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== orderKeyStorage) return;
      orderKeyRef.current = event.newValue;
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [orderKeyStorage]);

  // Ref for smooth-scrolling to products section
  const productsRef = useRef<HTMLDivElement>(null);

  /** Language switch — the visible content changes language, so the document
   *  must say which one it is (audit T1 #8, WCAG 3.1.2). dir stays rtl. */
  const toggleLang = useCallback(() => {
    setLang((l) => {
      const next = l === 'ar' ? 'en' : 'ar';
      document.documentElement.lang = next;
      return next;
    });
  }, []);

  const currency = project.currency;

  // Perf: the quick-add / stepper handlers read the cart through a ref, so their
  // identity stays stable and React.memo on MenuProductRow can skip the cards
  // that did not change. A callback closing over `cart` would get a new identity
  // on every tap and re-render the entire grid.
  const cartRef = useRef(cart);
  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  // Persist the in-progress cart (keyed per project+table) so a reload or a
  // backgrounded-tab eviction does not lose the order the customer built. The
  // server re-validates stock/prices at checkout, so a stale cart fails closed.
  const cartStorageKey = `dokan-cart:${project.slug}:${tableSlug}`;
  // The restore below is deferred one frame (so it cannot cascade a render), and
  // the persist effect runs in the SAME commit with the initial `[]` — without
  // this flag it wrote "[]" to storage BEFORE the deferred read, so the saved
  // cart was not merely ignored: it was erased on every mount.
  const cartRestoredRef = useRef(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      try {
        const raw = localStorage.getItem(cartStorageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as { at?: number; lines?: CartLine[] } | CartLine[];
          // A bare array is a pre-2026-12-06 record: no age, so treat it as stale.
          // Restoring yesterday's cart brings yesterday's prices and sold-out
          // lines, and the 409 at checkout reads as the shop refusing the order.
          if (!Array.isArray(parsed) && parsed?.at && Date.now() - parsed.at < CART_TTL_MS) {
            setCart(Array.isArray(parsed.lines) ? parsed.lines : []);
          } else {
            localStorage.removeItem(cartStorageKey);
          }
        }
      } catch {}
      cartRestoredRef.current = true;
    });
    return () => cancelAnimationFrame(raf);
  }, [cartStorageKey]);
  useEffect(() => {
    if (!cartRestoredRef.current) return;
    try {
      localStorage.setItem(cartStorageKey, JSON.stringify({ at: Date.now(), lines: cart }));
    } catch {}
  }, [cart, cartStorageKey]);

  // Perf: defer the search filter so typing never blocks on a large menu.
  const deferredQuery = useDeferredValue(menuQuery);

  // The rule itself is `filterMenuProducts` in lib/menu-cart (pure, tested).
  const filtered = useMemo(
    () => filterMenuProducts(products, activeCategory, deferredQuery),
    [products, activeCategory, deferredQuery]
  );

  // البحث يظهر لأي منيو فيه 4 أصناف أو أكثر — حدّ 12 كان قاعدة خفية
  const showMenuSearch = products.length >= 4;

  const total = useMemo(() => cartTotal(cart, currency), [cart, currency]);
  const itemCount = useMemo(() => cartItemCount(cart), [cart]);

  // Perf: O(1) quantity lookup per card. The old qtyOf(p.id) filtered the whole
  // cart once per product on every render — O(P×lines) per cart change.
  const cartQtyByProduct = useMemo(() => qtyByProduct(cart), [cart]);

  // Perf: group once per (filtered, categories) change instead of running
  // categories.some() + filtered.filter() inside the render map every render.
  const productsByCategory = useMemo(() => groupByCategory(filtered), [filtered]);

  const visibleCategories = useMemo(
    () => categoriesWithProducts(categories, productsByCategory),
    [categories, productsByCategory]
  );

  // Uncategorized products (category deleted → SET NULL): keep them visible.
  const uncategorized = useMemo(() => uncategorizedProducts(filtered), [filtered]);

  /** Scroll products into view when category changes (mobile smooth UX) */
  const handleCategoryChange = useCallback((catId: string | 'all') => {
    setActiveCategory(catId);
    // Small delay so React renders filtered items first
    setTimeout(() => {
      productsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  }, []);

  const openProduct = useCallback((p: ProductWithOptions, preselect?: string) => {
    setPicker(p);
    // An add-on chip on the card opens the sheet with that variety already
    // ticked; the customer still answers any required group.
    setSelectedOptions(preselect ? [preselect] : []);
    setItemNotes('');
    setPickerQty(1);
    setEditingKey(null);
  }, []);

  const addWithChoice = useCallback(
    (p: ProductWithOptions, choiceId: string) => openProduct(p, choiceId),
    [openProduct]
  );

  /**
   * Re-open the picker on an existing line (audit 2026-10-22: changing a size
   * meant deleting the line and rebuilding it from the product grid).
   * Choice ids are seeded from the line's snapshot; a variety the merchant has
   * since removed simply fails validation again, which is the honest outcome.
   */
  const openEdit = useCallback(
    (line: CartLine) => {
      const product = products.find((p) => p.id === line.productId);
      if (!product) return;
      setPicker(product);
      setSelectedOptions(line.addons.map((a) => a.id));
      setItemNotes(line.notes);
      setPickerQty(line.quantity);
      setEditingKey(line.key);
      setCartOpen(false);
    },
    [products]
  );

  /** Single-choice groups replace; multi groups append up to their max. */
  function toggleOption(group: ProductOptionGroup, choiceId: string) {
    setSelectedOptions((prev) => toggleOptionSelection(prev, group, choiceId));
  }

  function confirmAdd() {
    if (!picker) return;
    const groups = picker.option_groups || [];
    // Validation + pricing + the line key live in lib/menu-cart (pure, tested):
    // a stale render can never add a half-configured line, and the quick-add path
    // and this one must agree on what "the same line" means.
    const built = buildPickedLine(
      picker,
      groups,
      selectedOptions,
      itemNotes,
      currency,
      pickerQty,
      displayName(picker)
    );
    if (!built.ok) {
      toast.error(built.message);
      return;
    }
    const { line } = built;
    const editing = editingKey;
    const alreadyInCart = !editing && cart.some((l) => l.key === line.key);

    // An edit removes the old line first: its identity may have changed (size,
    // note), and adding without removing would leave a ghost of the old one.
    setCart((prev) => addUnits(editing ? removeLine(prev, editing) : prev, line));
    setPicker(null);
    setEditingKey(null);
    setPickerQty(1);

    // Visual feedback: flash badge on the product card + toast
    setLastAddedKey(picker.id);
    if (lastAddedTimer.current) clearTimeout(lastAddedTimer.current);
    lastAddedTimer.current = setTimeout(() => setLastAddedKey(null), 800);
    toast.success(editing ? 'تم تعديل الصنف' : alreadyInCart ? 'زادت الكمية' : 'أُضيف إلى السلة', {
      duration: 1200,
    });
  }

  // Quick-Add: add directly without addon picker.
  // Memoised and cart-ref-based: an identity that changed with the cart would
  // defeat MenuProductRow's memo and re-render every card on each tap.
  const quickAdd = useCallback((p: ProductWithOptions) => {
    const current = cartRef.current;
    // UX-6 guard: sold-out cards already block interaction, but the picker/
    // stepper paths must never queue an unavailable item (server would 400).
    // 0018: a tracked product with 0 portions left is sold out too.
    if (isSoldOut(p)) return;
    // Stock cap — never let the cart hold more portions than remain. The
    // server rejects the WHOLE order at checkout otherwise, so catching it on
    // the stepper is the difference between a nudge and a failed checkout.
    const inCart = productQtyInCart(current, p.id);
    if (inCart >= maxOrderableQty(p)) {
      toast.error('وصلت للكمية المتوفرة من هذا الصنف', { duration: 1600 });
      return;
    }
    // Any group with a pickable variety needs the picker — the customer has to
    // choose before the line can be priced.
    if (needsPicker(p)) {
      openProduct(p);
      return;
    }
    // The line (and its key) come from lib/menu-cart, so a quick-add and a
    // picker-add of the same product land on the SAME cart line.
    const line = buildQuickLine(p, currency, displayName(p));
    const alreadyInCart = current.some((l) => l.key === line.key);
    setCart((prev) => addLine(prev, line).lines);
    // Visual feedback
    setLastAddedKey(p.id);
    if (lastAddedTimer.current) clearTimeout(lastAddedTimer.current);
    lastAddedTimer.current = setTimeout(() => setLastAddedKey(null), 800);
    toast.success(alreadyInCart ? 'زادت الكمية' : 'أُضيف إلى السلة', { duration: 2000 });
  }, [currency, openProduct, displayName]);

  /**
   * Remove a line with an undo. The cart sheet's «−» at qty 1 used to decrement to zero and
   * drop the add-ons and the note silently (critique 2027-01-02, F6); the whole previous
   * cart is the undo snapshot, so «تراجع» restores the line exactly as it was.
   */
  const removeLineWithUndo = useCallback((line: CartLine) => {
    const before = cartRef.current;
    setCart(before.filter((l) => l.key !== line.key));
    toast(`أزلنا ${line.productName}`, {
      duration: 6000,
      action: { label: 'تراجع', onClick: () => setCart(before) },
    });
  }, []);

  const updateQty = useCallback(
    (key: string, delta: number) => {
      // Cap increments at remaining stock, same rule as quickAdd — otherwise the
      // server rejects the WHOLE order at checkout with a per-line stock error.
      if (delta > 0) {
        const line = cartRef.current.find((l) => l.key === key);
        if (line) {
          const p = products.find((x) => x.id === line.productId);
          if (p && line.quantity >= maxOrderableQty(p)) {
            toast.error('وصلت للكمية المتوفرة من هذا الصنف', { duration: 1600 });
            return;
          }
        }
      }
      setCart((prev) => changeQuantity(prev, key, delta));
    },
    [products]
  );

  /** Decrement the most recently added cart line for this product. Declared here
   *  (a hook, so it must precede every early return) with a stable identity and
   *  the product as its argument, so the memoised card needs no per-card closure. */
  const decrementProduct = useCallback(
    (p: MenuProduct) => {
      const key = lastProductLineKey(cartRef.current, p.id);
      if (key) updateQty(key, -1);
    },
    [updateQty]
  );

  async function placeOrder() {
    if (!cart.length && !queuedOrder) return;
    // An unconfirmed queued order owns this button: resending the NEW cart under
    // the OLD key would either be rejected as a replay or, worse, create the
    // duplicate this whole path exists to prevent.
    if (queuedOrder) {
      void submitQueued(queuedOrder);
      return;
    }
    // The name is required (owner decision 2026-12-05) — the server rejects a
    // nameless order with 400 «الاسم مطلوب», so refuse here with the same words
    // and keep the sheet open on the field instead of round-tripping a failure.
    if (!guestLabel.trim()) {
      setOrderError(
        isPickup
          ? 'اكتب اسمك أولاً — بناديك باسمك عند السيارة'
          : 'اكتب اسمك أولاً — ينادى به طلبك على الطاولة'
      );
      return;
    }
    // PROD-02b: a car-pickup order without a phone is a car we cannot call.
    if (isPickup && normalisePhone(guestPhone) === null) {
      setOrderError('اكتب رقم جوالك — نحتاج نتصل عليك إذا احتجرنا طلبك');
      return;
    }
    setSubmitting(true);
    // One idempotency key per checkout attempt, minted on the FIRST attempt and
    // reused by every retry (button press, offline queue replay, background
    // sync). Holding it in a ref is what makes that possible: a fresh
    // crypto.randomUUID() per call would give each retry a new key and defeat
    // the whole point (migration 0014). The key is also persisted so a refresh
    // or a second tab reuses it, and cleared only once the order is confirmed.
    if (!orderKeyRef.current) {
      orderKeyRef.current = readOrderKey(orderKeyStorage) ?? newClientRequestId();
    }
    writeOrderKey(orderKeyStorage, orderKeyRef.current);
    const idempotencyKey = orderKeyRef.current;
    try {
      const res = await fetch('/api/public/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectSlug: project.slug,
          tableSlug,
          tableToken: isPickup ? undefined : tableToken,
          mode: isPickup ? 'pickup' : undefined,
          clientRequestId: idempotencyKey,
          notes: orderNotes.trim() || undefined,
          guestId: guestId || undefined,
          guestLabel: guestLabel.trim() || undefined,
          guestPhone: isPickup ? normalisePhone(guestPhone) ?? undefined : undefined,
          carPlate: isPickup ? normalisePlate(carPlate) ?? undefined : undefined,
          carDescription: isPickup ? normaliseCarDescription(carDescription) ?? undefined : undefined,
          paymentPreference: isPickup ? paymentPreference : undefined,
          items: cart.map((l) => ({
            productId: l.productId,
            quantity: l.quantity,
            optionIds: l.addons.map((a) => a.id),
            notes: l.notes || undefined,
          })),
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        replayed?: boolean;
        guestTotal?: number | null;
        order?: { id: string; status: string; totalAmount: number; orderNumber: number };
      };
      if (!res.ok || !data.order) {
        // A 4xx means the server did NOT create this order, so the key is spent:
        // holding it while the customer edits the cart would keep replaying a
        // payload the server already refused. 429 is the exception — the rate
        // limiter is a «try again», not a verdict, so the key is kept for the
        // retry. Keep it on 5xx too, where the request may still be in flight.
        if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          orderKeyRef.current = null;
          clearOrderKey(orderKeyStorage);
        }
        // D10: keep the error visible next to the confirm button so the
        // customer can retry — a toast disappears and leaves them stuck.
        setOrderError(data.error || 'فشل إرسال الطلب');
        return;
      }
      setOrderError(null);
      // UX-6: if the merchant changed a price while the customer was
      // collecting, the server total wins — say so instead of silently
      // charging a different amount than the cart showed.
      if (Math.abs(Number(data.order.totalAmount) - total) > 0.0005) {
        toast('تم تحديث سعر بعض الأصناف — المبلغ المعروض هو النهائي', { duration: 4000 });
      }
      void removePendingOrder(idempotencyKey).catch(() => {});
      applyOrderSuccess(data.order, data.guestTotal ?? null, cart);
    } catch {
      // FIX-W-002: حفظ الطلب في IndexedDB + تسجيل Background Sync —
      // عند عودة الاتصال يُرسل تلقائيًا (Chromium). Safari/Firefox:
      // زر إعادة المحاولة (D10) يغطيهم.
      try {
        const payload: PendingOrderPayload = {
          projectSlug: project.slug,
          tableSlug,
          // The queued payload is replayed verbatim by the service worker, so the token
          // has to travel with it — otherwise the replay would be rejected on enforcement.
          tableToken: isPickup ? undefined : tableToken,
          mode: isPickup ? 'pickup' : undefined,
          // SAME key as the attempt that just failed. The service worker
          // replays this payload verbatim, so the server recognises it as a
          // retry of one checkout and returns the original order if the
          // earlier attempt actually landed.
          clientRequestId: idempotencyKey,
          notes: orderNotes.trim() || undefined,
          guestId: guestId || undefined,
          guestLabel: guestLabel.trim() || undefined,
          guestPhone: isPickup ? normalisePhone(guestPhone) ?? undefined : undefined,
          carPlate: isPickup ? normalisePlate(carPlate) ?? undefined : undefined,
          carDescription: isPickup ? normaliseCarDescription(carDescription) ?? undefined : undefined,
          paymentPreference: isPickup ? paymentPreference : undefined,
          items: cart.map((l) => ({
            productId: l.productId,
            quantity: l.quantity,
            optionIds: l.addons.map((a) => a.id),
            notes: l.notes || undefined,
          })),
        };
        queuedCartRef.current = [...cart];
        await queuePendingOrder(idempotencyKey, payload);
        const syncRegistered = await registerPendingOrderSync().catch(() => false);
        setOrderError(
          syncRegistered
            ? 'تعذّر الاتصال — حُفظ الطلب وسيُرسل تلقائيًا عند عودة الإنترنت'
            : 'تعذّر الاتصال — حُفظ الطلب، اضغط إعادة المحاولة عند عودة الإنترنت'
        );
      } catch {
        queuedCartRef.current = null;
        setOrderError('تعذّر الاتصال وحفظ الطلب — أعد المحاولة عند عودة الإنترنت');
      }
    } finally {
      setSubmitting(false);
    }
  }

  /**
   * Poll the request until the server says something definitive.
   *
   * A waiter call ends when the staff resolves it. A bill has two steps the old
   * poll collapsed into one: the shop must ACCEPT it first, and only then does
   * the bill itself arrive (lines + total). «تم» without an acceptance means the
   * shop handled the request — it must not fake a bill the shop never approved.
   */
  function pollServiceRequest(id: string, kind: 'waiter' | 'bill') {
    // A bill can be accepted long after the request (a busy shift, a table that
    // asked early). The first minutes poll fast; after that the interval relaxes
    // instead of giving up, so the guest who keeps the menu open still receives
    // the bill 40 minutes later.
    const startedAt = Date.now();
    const deadline = startedAt + (kind === 'bill' ? 45 * 60 * 1000 : 2 * 60 * 1000);
    const nextDelay = (elapsed: number) => (elapsed < 5 * 60 * 1000 ? 5000 : elapsed < 15 * 60 * 1000 ? 15000 : 30000);
    const tick = async () => {
      const elapsed = Date.now() - startedAt;
      if (Date.now() > deadline) return;
      try {
        const res = await fetch(
          `/api/public/service-request-status?projectSlug=${encodeURIComponent(project.slug)}&id=${encodeURIComponent(id)}`
        );
        if (res.ok) {
          const data = (await res.json().catch(() => null)) as {
            resolved?: boolean;
            approved?: boolean;
            bill?:
              | (BillSummary & { currency: string; tableNumber: number | null; iban: string | null })
              | null;
          } | null;
          if (kind === 'bill' && data?.approved && data.bill) {
            setTableBill(data.bill);
            setBillOpen(true);
            toast.success('وافق المتجر — هذي فاتورتك');
            return;
          }
          if (data?.resolved) {
            // Waiter: the staff is on the way. Bill resolved without approval:
            // the shop handled it at the counter, so say that instead of «الفاتورة قادمة».
            toast.success(
              kind === 'waiter'
                ? 'الموظف قادم'
                : 'المتجر استلم طلبك — الفاتورة عند الكاشير'
            );
            return;
          }
        }
      } catch {
        // network error — try again next tick
      }
      pollTimerRef.current = setTimeout(tick, nextDelay(elapsed));
    };
    // M7 (audit 2026-11-30): a second «نداء النادل» / «طلب الفاتورة» replaced pollTimerRef
    // without clearing the running loop, leaving the first poll cycling in the background.
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    // First look 1.5s in: the staff often accepts within a second or two, and the
    // old flat 5s head start was pure dead air on the guest's screen.
    pollTimerRef.current = setTimeout(tick, 1500);
  }

  /**
   * Rebuild a past order into the cart from the CURRENT menu. Lines that no
   * longer exist (deleted product, removed choice, sold out) are counted and
   * reported — never silently dropped.
   */
  function reorderPastOrder(items: MyOrderItem[]) {
    const { lines, skipped } = reorderLines(items, products, currency);
    if (!lines.length) {
      toast.error('الأصناف ما عادت متوفرة — حدّث القائمة');
      return;
    }
    setCart((prev) => {
      let next = prev;
      for (const line of lines) {
        next = addUnits(next, line).map((l) =>
          l.key === line.key ? { ...l, quantity: Math.min(l.quantity, 99) } : l
        );
      }
      return next;
    });
    setOrdersOpen(false);
    setCartOpen(true);
    toast.success(
      skipped > 0
        ? `أضفنا طلبك — تخطّينا ${skipped} صنف ما عاد متوفر`
        : 'أضفنا طلبك السابق للسلة'
    );
  }

  async function callService(kind: 'waiter' | 'bill') {
    // No round trip for a request the server is going to refuse: say which of
    // the two gates is closed (shop closed, or no QR token on this device).
    if (!orderingEnabled) {
      toast.error(
        !acceptingOrders
          ? 'المتجر مسكّر الحين — تقدر تتصفح القائمة'
          : !openByHours
            ? 'المتجر مغلق حاليًا حسب ساعات العمل — تقدر تتصفح القائمة'
            : 'امسح رمز الطاولة (QR) لطلب خدمة'
      );
      return;
    }
    setBusyAction(kind);
    try {
      const res = await fetch(`/api/public/${kind}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectSlug: project.slug,
          tableSlug,
          tableToken,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        id?: string;
        /** The open request already existed — same id, nothing new was sent. */
        existing?: boolean;
        error?: string;
      } | null;
      if (!res.ok) {
        // Surface the server's reason (rate limited / stale QR / unknown table)
        // instead of a generic failure — the customer needs to know whether to
        // wait or to rescan, and a bare «تعذّر إرسال الطلب» tells them neither.
        toast.error(data?.error || 'تعذّر إرسال الطلب');
        return;
      }
      toast.success(
        kind === 'waiter'
          ? data?.existing
            ? 'طلب الموظف مسجّل — في الطريق'
            : 'تم استدعاء الموظف'
          : data?.existing
            ? 'طلبك مسجّل — بانتظار موافقة المتجر'
            : 'وصل طلبك — بانتظار موافقة المتجر'
      );
      if (data?.id) {
        // The id is the only key to the bill that will appear once the shop
        // accepts it; losing it on a reload would lose the bill itself.
        if (kind === 'bill') {
          rememberBillRequest(billRequestKey(project.slug, tableSlug), data.id);
        }
        pollServiceRequest(data.id, kind);
      }
    } catch {
      toast.error('تعذّر الاتصال');
    } finally {
      setBusyAction(null);
    }
  }

  // ======== ORDER DONE SCREEN (FIX-C-003: extracted component) ========
  if (orderDone) {
    return (
      <OrderSuccessState
        orderNumber={orderDone.orderNumber}
        orderId={orderDone.id}
        projectSlug={project.slug}
        totalAmount={orderDone.totalAmount}
        currency={currency}
        guestLabel={guestLabel || null}
        guestTotal={orderDone.guestTotal}
        busyAction={busyAction}
        onCallService={callService}
        showService={!isPickup}
        onOrderMore={() => setOrderDone(null)}
        canReorder={!!lastCart?.length}
        onReorder={() => {
          if (lastCart?.length) {
            setCart(lastCart);
            setOrderDone(null);
            setCartOpen(true);
          }
        }}
      />
    );
  }

  // ======== CART BAR BADGE ========
  const cartBadge = itemCount > 0;

  // ---- Product picker: option groups, live total, and the one reason the
  // "add" button is still disabled. All derived from the SAME rules module the
  // server prices with, so the UI can never accept something the API rejects.
  const pickerGroups = picker
    ? (picker.option_groups || []).filter((g) => availableChoices(g).length > 0)
    : [];
  const pickerViolation = picker
    ? validateOptionSelection(picker.option_groups || [], selectedOptions)
    : null;
  const pickerUnit = picker
    ? Number(picker.price) +
      selectedChoices(picker.option_groups || [], selectedOptions).reduce(
        (sum, c) => sum + Number(c.price),
        0
      )
    : 0;
  // The header shows what the LINE costs, not the unit — once the sheet has a
  // quantity stepper, a unit price there would contradict the cart.
  const pickerTotal = picker ? money(pickerUnit * pickerQty, currencyDecimals(currency)) : 0;
  // Stock ceiling for the stepper: what is left for this product, plus the units
  // the line being edited already holds (they are its own).
  const pickerMaxQty = picker
    ? Math.max(
        1,
        maxOrderableQty(picker) - productQtyInCart(cart, picker.id) + (editingKey ? pickerQty : 0)
      )
    : 1;

  /** Render a single product card — mockup: bordered grid card + stepper. */
  function renderProduct(p: ProductWithOptions, isFirst = false) {
    return (
      <MenuProductRow
        key={p.id}
        product={p}
        currency={currency}
        isFirst={isFirst}
        lastAdded={lastAddedKey === p.id}
        quantity={cartQtyByProduct.get(p.id) ?? 0}
        displayName={displayName(p)}
        onQuickAdd={quickAdd}
        onOpenDetails={openProduct}
        onAddWithChoice={addWithChoice}
        onDecrement={decrementProduct}
      />
    );
  }

  // ======== MAIN MENU ========
  return (
    <div className="min-h-dvh bg-[var(--color-bg)]">
      {/* D7: offline notice — replaces the full-screen blocker (design: the
          customer should still be able to browse the cached menu) */}
      <OfflineBanner />
      <MenuHeader
        projectName={project.name}
        tableNumber={table?.number ?? null}
        showService={!isPickup}
        lang={lang}
        showLangToggle={products.some((p) => p.name_en)}
        onToggleLang={toggleLang}
        busyAction={busyAction}
        onCallService={callService}
        pickup={isPickup}
        orderingOpen={orderingOpen}
        projectSlug={project.slug}
        hasOrders={Boolean(activeOrder || lastOrder)}
        onOpenOrders={() => setOrdersOpen(true)}
        hasBill={tableBill !== null}
        onOpenBill={() => setBillOpen(true)}
      />

      {/* «طلبك #52 · قيد التحضير» — the device's open order, one tap to the pager. */}
      {activeOrder && (
        <div className="menu-shell px-4 pt-3">
          <Link
            href={`/${project.slug}/order/${activeOrder.id}`}
            className={`flex min-h-12 items-center justify-between gap-2 rounded-[var(--radius-md)] border px-3 py-2 ${
              activeOrder.status === 'ready'
                ? 'border-[var(--color-success)] bg-[var(--color-success-tint)] text-[var(--color-success)]'
                : 'border-[var(--color-primary)] bg-[var(--color-primary-tint)] text-[var(--color-primary)]'
            }`}
          >
            <span className="text-sm font-bold">
              طلبك <Num>{activeOrder.orderNumber}</Num> · {ORDER_STATUS_LABELS[activeOrder.status]}
            </span>
            <span className="text-caption font-semibold underline">تابع الطلب</span>
          </Link>
        </div>
      )}

      {/* «أعد طلبك السابق» — one tap refills the cart from the live menu. */}
      {!activeOrder && lastOrder && cart.length === 0 && (
        <div className="menu-shell px-4 pt-3">
          <button
            type="button"
            onClick={() => reorderPastOrder(lastOrder.order_items)}
            className="btn btn-secondary w-full justify-between"
          >
            <span className="text-sm font-bold">أعد طلبك السابق</span>
            <span className="text-caption text-[var(--color-text-secondary)]">
              <Num>{lastOrder.order_number}</Num> · <Num>{(lastOrder.order_items ?? []).length}</Num> أصناف
            </span>
          </button>
        </div>
      )}

      {!orderingOpen ? (
        <div className="menu-shell px-4 pt-2" role="status">
          <p className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-caption text-[var(--color-text-secondary)]">
            {acceptingOrders
              ? `المتجر مغلق حاليًا حسب ساعات العمل${hoursSummary ? ` (${hoursSummary})` : ''} — تفضّل القائمة، والطلب يتاح أول ما يفتح.`
              : 'المتجر مسكّر الحين — تفضّل القائمة، والطلب يتاح أول ما يفتح.'}
          </p>
        </div>
      ) : null}

      {/* F1 (critique 2027-01-02): a shared store link carries no table token, so a diner could
          add items and only meet the QR gate inside the cart. Say it before the first tap. */}
      {clientReady && orderingOpen && !isPickup && requireToken && !tableToken ? (
        <div className="menu-shell px-4 pt-2" role="status">
          <p className="rounded-[var(--radius-md)] border border-[var(--color-primary)] bg-[var(--color-primary-tint)] px-3 py-2 text-caption text-[var(--color-text)]">
            للطلب من الطاولة امسح رمز QR الموجود على طاولتك — تقدر تتصفّح القائمة الحين.
          </p>
        </div>
      ) : null}

      {/* PROD-02b — the car-pickup page shows where the store is, with a map link
          generated from address_ar (no API key, a plain Maps search). */}
      {isPickup && project.address_ar ? (
        <div className="menu-shell px-4 pt-2">
          <p className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-caption text-[var(--color-text-secondary)]">
            <span className="min-w-0 truncate">{project.address_ar}</span>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(project.address_ar)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-ghost btn-sm min-h-[44px] shrink-0"
            >
              الخريطة
            </a>
          </p>
        </div>
      ) : null}

      {orderingOpen && waitInfo && waitInfo.etaMinutes !== null ? (
        <div className="menu-shell px-4 pt-2" role="status">
          <p className="text-caption text-[var(--color-text-secondary)]">
            {waitInfo.busy ? 'المطبخ مشغول حاليًا' : 'المطبخ هادي'} — الانتظار الحالي ~{waitInfo.etaMinutes} دقيقة
          </p>
        </div>
      ) : null}

      {/* CATEGORIES — extracted component (wave 4 phase b) */}
      {categories.length > 0 && (
        <MenuCategoryPills
          categories={categories}
          activeCategory={activeCategory}
          onSelect={handleCategoryChange}
        />
      )}

      {/* The cart bar sits BEFORE the grid in the DOM: it is fixed, so this changes nothing
          on screen, but a keyboard user reaches «عرض السلة» before tabbing through 40 cards
          instead of after them (critique 2027-01-02, F13). */}
      {cartBadge && (
        <MenuCartBar
          itemCount={itemCount}
          total={total}
          currency={currency}
          onOpen={() => setCartOpen(true)}
        />
      )}

      <MenuProductArea
        mainRef={productsRef}
        showSearch={showMenuSearch}
        query={menuQuery}
        onQueryChange={setMenuQuery}
        filtered={filtered}
        activeCategory={activeCategory}
        visibleCategories={visibleCategories}
        productsByCategory={productsByCategory}
        uncategorized={uncategorized}
        categories={categories}
        renderProduct={renderProduct}
        cartBarShown={cartBadge}
      />

      {/* Platform credit — outside <main> so it never joins the product grid.
          pb-24 keeps it clear of the fixed cart bar on a phone. A <footer> (not a <div>) because
          content outside every landmark is an axe `region` violation on the customer route. */}
      <footer className="menu-shell px-4 pb-8 pt-2 text-center">
        <DokanCredit />
      </footer>

      {/* PRODUCT PICKER SHEET — extracted component (wave 4 phase b) */}
      {picker && (
        <ProductPickerSheet
          picker={picker}
          displayName={displayName(picker)}
          groups={pickerGroups}
          selectedOptionIds={selectedOptions}
          total={pickerTotal}
          currency={currency}
          notes={itemNotes}
          onNotesChange={setItemNotes}
          onToggleOption={toggleOption}
          violation={pickerViolation}
          quantity={pickerQty}
          maxQuantity={pickerMaxQty}
          onQuantityChange={setPickerQty}
          onConfirm={confirmAdd}
          onClose={() => setPicker(null)}
        />
      )}

      {/* طلباتي — this device's past orders; reorder rebuilds from the live menu */}
      {ordersOpen && guestId && (
        <MyOrdersSheet
          projectSlug={project.slug}
          guestId={guestId}
          currency={currency}
          onReorder={reorderPastOrder}
          onClose={() => setOrdersOpen(false)}
        />
      )}

      {/* فاتورتي — exists only after the shop accepted the request */}
      {billOpen && tableBill && (
        <TableBillSheet
          bill={tableBill}
          tableNumber={tableBill.tableNumber}
          onClose={() => setBillOpen(false)}
          projectSlug={project.slug}
          tableSlug={tableSlug}
          tableToken={tableToken}
        />
      )}

      {/* CART SHEET — FIX-C-003: extracted component */}
      {cartOpen && (
        <CartSheet
          open={cartOpen}
          orderingEnabled={orderingEnabled}
          blockedReason={blockedReason}
          lines={cart}
          currency={currency}
          orderNotes={orderNotes}
          onOrderNotesChange={(v) => setOrderNotes(v)}
          guestLabel={guestLabel}
          onGuestLabelChange={updateGuestLabel}
          guestPhone={guestPhone}
          onGuestPhoneChange={setGuestPhone}
          carPlate={carPlate}
          onCarPlateChange={setCarPlate}
          carDescription={carDescription}
          onCarDescriptionChange={setCarDescription}
          paymentPreference={paymentPreference}
          onPaymentPreferenceChange={setPaymentPreference}
          pickup={isPickup}
          onQty={updateQty}
          onRemove={removeLineWithUndo}
          onEdit={openEdit}
          submitting={submitting}
          orderError={orderError}
          onRetry={() => {
            setOrderError(null);
            placeOrder();
          }}
          onPlaceOrder={placeOrder}
          onClose={() => setCartOpen(false)}
        />
      )}
    </div>
  );
}
