'use client';

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from 'react';
import dynamic from 'next/dynamic';

// Opened only when a product needs options — not part of the POS first paint.
const PosAddonPicker = dynamic(
  () => import('@/components/pos/pos-addon-picker').then((m) => m.PosAddonPicker),
  { ssr: false }
);
import { lockBodyScroll } from '@/lib/use-body-scroll-lock';
import { Check, ChefHat, Search, ShoppingBag, WifiOff, X } from 'lucide-react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { formatMoney, money, currencyDecimals, newClientRequestId } from '@/lib/utils';
import { maxOrderableQty } from '@/lib/product-stock';
import type { OrderType, Product, ProductOptionGroup, ProductWithOptions, TableBoardRow } from '@/lib/types';
import {
  availableChoices,
  effectiveBounds,
  selectedChoices,
  validateOptionSelection,
} from '@/lib/product-options';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { CartPanel } from '@/components/pos/cart-panel';
import { PosProductGrid } from '@/components/pos/pos-product-grid';
import { PosMobileCart } from '@/components/pos/pos-mobile-cart';
import { PosOrderConfirmed } from '@/components/pos/pos-order-confirmed';
import { PosPaymentSheet } from '@/components/pos/pos-payment-sheet';

import { ProductCard } from '@/components/pos/product-card';
import type { PaymentMethod, PaymentTender, PosLine } from '@/components/pos/types';
import { toast } from 'sonner';
import { isSoldOut } from '@/lib/product-stock';
import { postPosOrder } from '@/lib/pos-submit';
import { CancelOrderDialog } from '@/components/dashboard/orders/cancel-order-dialog';
import {
  enqueuePosOrder,
  listPosQueue,
  pendingPosCount,
  removePosOrder,
  type PosQueuePayload,
} from '@/lib/pos-offline-queue';
import { cartTotal, needsPicker, productQtyInCart, toggleOptionSelection } from '@/lib/menu-cart';
import {
  addPosLine,
  availablePosProducts,
  buildPosLine,
  changePosQty,
  posStockCheck,
  searchPosProducts,
  filterPosByCategory,
  setPosQty,
} from '@/lib/pos-cart';


export function PosClient({
  projectId,
  currency,
  products,
  productFrequency,
  categories = [],
  tables = [],
  initialBoard = [],
}: {
  projectId: string;
  currency: string;
  products: ProductWithOptions[];
  /** UX-U12: تكرار طلبات آخر 7 أيام لكل منتج — لتصدر الأكثر طلبًا */
  productFrequency?: Record<string, number>;
  /** Menu categories for the cashier filter (UX-17). */
  categories?: { id: string; name: string }[];
  /** Active tables for a dine-in sale. */
  tables?: { id: string; number: number; slug: string }[];
  /** table_board(): which tables are busy and for how much. */
  initialBoard?: TableBoardRow[];
}) {
  const [type, setType] = useState<OrderType>('drivethru');
  const [tableId, setTableId] = useState<string | null>(null);
  const [board, setBoard] = useState<TableBoardRow[]>(initialBoard);

  const boardByTable = useMemo(() => new Map(board.map((r) => [r.table_id, r])), [board]);

  const loadBoard = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase.rpc('table_board', { p_project_id: projectId });
    if (data) setBoard(data as TableBoardRow[]);
  }, [projectId]);
  const [lines, setLines] = useState<PosLine[]>([]);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [picker, setPicker] = useState<ProductWithOptions | null>(null);
  const [selectedOptions, setSelectedOptions] = useState<string[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  // Payment step: «تأكيد الطلب» opens the method sheet; the method is chosen
  // there and only then is the order sent.
  const [paymentOpen, setPaymentOpen] = useState(false);
  // F6 (audit 2026-11-30): end-of-day close dialog + its result.
  const [closeDayOpen, setCloseDayOpen] = useState(false);
  const [closeDayBusy, setCloseDayBusy] = useState(false);
  // After midnight the shift that just ended is YESTERDAY; closing "today" then
  // books a 00:00-00:40 window and the evening's turnover lands in no report.
  const [closeYesterday, setCloseYesterday] = useState(false);
  const [closeDayResult, setCloseDayResult] = useState<{
    cash_total: number; benefitpay_total: number; cancelled_count: number;
    unpaid_total: number; net_total: number; tables_closed: number;
    unspecified_total?: number; business_day?: string; already_closed?: boolean;
    refunded_total?: number; refunded_count?: number;
    refunded_cash_total?: number; refunded_benefitpay_total?: number; net_collected?: number;
  } | null>(null);
  // Last successful order — drives the "وصل المطبخ" confirmation banner.
  const [lastConfirmed, setLastConfirmed] = useState<{
    /** Needed to void a sale rung by mistake — the only correction path. */
    orderId: string;
    orderNumber: number;
    totalAmount: number;
    /** F4: the change owed back, when the sale was cash with a tendered amount. */
    cashChange?: number;
  } | null>(null);
  const [voiding, setVoiding] = useState<{ orderId: string; orderNumber: number } | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const pickerKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      // Only the picker handled Escape; the MOBILE CART (aria-modal, but focus
      // stayed on the bar behind it) could not be dismissed from the keyboard.
      if (paymentOpen) return; // the payment sheet owns Escape while it is up
      if (pickerRef.current) setPicker(null);
      else setCartOpen(false);
      return;
    }
    if (e.key !== 'Tab') return;
    const el = pickerRef.current;
    if (!el) return;
    const focusable = el.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
  }, [paymentOpen]);

  // Scroll lock + keyboard trap while ANY overlay is open. The PAYMENT sheet was
  // missing here although it declares aria-modal="true": on desktop cartOpen is
  // always false, so the last step of every sale had no lock, no Escape and no
  // focus move at all.
  useEffect(() => {
    if (!picker && !cartOpen && !paymentOpen) return;
    document.addEventListener('keydown', pickerKeyDown);
    // Scroll lock (iOS-safe) — one implementation, lib/use-body-scroll-lock.
    const unlockBody = lockBodyScroll();
    return () => {
      document.removeEventListener('keydown', pickerKeyDown);
      unlockBody();
    };
  }, [picker, cartOpen, paymentOpen, pickerKeyDown]);

  // UX-U12: ترتيب الأكثر طلبًا أولًا (آخر 7 أيام) — يحافظ على sort_order كـ
  // tiebreaker للاستقرار. القاعدة نفسها في lib/pos-cart (نقية ومختبَرة).
  const available = useMemo(
    () => availablePosProducts(products, productFrequency),
    [products, productFrequency]
  );

  // Cashier search — filters by Arabic/English name; Enter quick-adds the top
  // hit. `q` is kept for the empty state: "no match" and "no products" are
  // different messages to a cashier.
  const q = query.trim().toLowerCase();
  // The GRID renders from the deferred query, not the live one: the input is
  // updated in React's urgent lane while the filter + re-render of a possibly
  // hundreds-of-cards grid is deferred, so a fast typist never waits on the
  // grid to repaint before the next key lands (INP on POS, wave 8).
  const deferredQuery = useDeferredValue(query);
  const inCategory = useMemo(() => filterPosByCategory(available, category), [available, category]);
  const filtered = useMemo(
    () => searchPosProducts(inCategory, deferredQuery),
    [inCategory, deferredQuery]
  );

  // Cashier keyboard shortcuts (desktop): "/" focuses search, Enter in the
  // search field quick-adds the top filtered product (addon products open the
  // picker — same behavior as tapping the card). Enter acts on the IMMEDIATE
  // query (what is on screen), not the deferred one the grid may still be
  // catching up to.
  const onSearchKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        const hit = searchPosProducts(inCategory, query)[0];
        if (!hit) return;
        e.preventDefault();
        openProduct(hit);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [inCategory, query, openProduct, picker, cartOpen]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (picker || cartOpen) return;
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [picker, cartOpen]);

  const total = useMemo(() => cartTotal(lines, currency), [lines, currency]);

  // ---- Picker: the groups that actually have a pickable variety, and the one
  // reason «إضافة للسلة» is still disabled. Same rules module as the API.
  const pickerGroups = picker
    ? (picker.option_groups || []).filter((g) => availableChoices(g).length > 0)
    : [];
  const pickerViolation = picker
    ? validateOptionSelection(picker.option_groups || [], selectedOptions)
    : null;

  function openProduct(p: ProductWithOptions) {
    // The picker is needed whenever the product has a group with a pickable
    // variety — the cashier must choose before the line can be priced.
    if (needsPicker(p)) {
      setPicker(p);
      setSelectedOptions([]);
    } else {
      addLine(p, [], [], 1, false);
    }
  }

  function addLine(
    p: ProductWithOptions,
    optionIds: string[],
    addonLabels: string[],
    qty = 1,
    silent = false
  ) {
    // Stock (0018). A tracked product with nothing left reads as unavailable,
    // and no sale may exceed what remains — the server rejects the WHOLE order
    // at checkout, so it has to be caught here where the cashier can react.
    // Guard + price + key live in lib/pos-cart (pure, tested). A miss here is a
    // sale the SERVER rejects at checkout, in front of a queue.
    const check = posStockCheck(p, productQtyInCart(lines, p.id), qty);
    if (!check.ok) {
      if (!silent) toast.error(check.message);
      return;
    }
    const line = buildPosLine(p, optionIds, addonLabels, qty, currency);
    setLines((prev) => addPosLine(prev, line, qty));
    if (!silent) toast.success('تمت الإضافة إلى السلة');
    setPicker(null);
  }

  function confirmOptions() {
    if (!picker) return;
    const groups = picker.option_groups || [];
    const violation = validateOptionSelection(groups, selectedOptions);
    if (violation) {
      toast.error(violation.message);
      return;
    }
    addLine(
      picker,
      selectedOptions,
      selectedChoices(groups, selectedOptions).map((c) => c.name)
    );
  }

  /** Single-choice groups replace; multi groups append up to their max.
   *  The menu's rule, shared — the two surfaces must not disagree. */
  function toggleOption(group: ProductOptionGroup, choiceId: string) {
    setSelectedOptions((prev) => toggleOptionSelection(prev, group, choiceId));
  }

  // ---------- Quick action: repeat last order ----------
  // One tap restores the previous (non-cancelled) order's lines into the
  // cart. No modal, no top-sellers query — the cashier's highest-frequency
  // action is re-ordering the same drinks, and this keeps it to a single
  // DB read + fills the cart.
  const [repeatLoading, setRepeatLoading] = useState(false);

  const repeatLastOrder = useCallback(async () => {
    if (repeatLoading) return;
    setRepeatLoading(true);
    try {
      const supabase = createClient();
      const { data: last } = await supabase
        .from('orders')
        .select('order_number, order_items(product_id, quantity, addons)')
        .eq('project_id', projectId)
        .is('service_type', null)
        .not('status', 'eq', 'cancelled')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      const items = (last?.order_items ?? []) as {
        product_id: string | null;
        quantity: number;
        addons: { id: string; name: string }[] | null;
      }[];
      if (!items.length) {
        toast.error('ما فيه طلب سابق قابل للتكرار');
        return;
      }
      let added = 0;
      for (const it of items) {
        const p = products.find((x) => x.id === it.product_id);
        if (!p || !p.is_available) continue;
        const optionIds = (it.addons ?? []).map((a) => a.id);
        const labels = (it.addons ?? []).map((a) => a.name);
        addLine(p, optionIds, labels, it.quantity, true);
        added += 1;
      }
      toast.success(
        added > 0
          ? `تمت إعادة الطلب — ${added} صنف`
          : 'المنتجات غير متاحة حاليًا'
      );
    } catch {
      toast.error('تعذّر جلب آخر طلب');
    } finally {
      setRepeatLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repeatLoading, projectId, products]);

  // Stock ceiling for the steppers. addLine checked stock, but «+» and the
  // quantity field did not — a cashier could nudge a line past the shelf, and the
  // server then rejected the WHOLE basket at payment (409 OUT_OF_STOCK) with a
  // queue waiting. Clamp here, with the same helper the customer menu uses.
  // The shelf is shared by every line of the same product (sizes, add-ons), so
  // the cap has to discount what the OTHER lines already hold — otherwise two
  // variants at qty N each pass the clamp and the server 409s at payment.
  function capToStock(productId: string, qty: number, exceptKey: string | undefined, list: PosLine[]): number {
    const p = products.find((x) => x.id === productId);
    if (!p) return qty;
    const held = list.reduce(
      (sum, l) => (l.productId === productId && l.key !== exceptKey ? sum + l.quantity : sum),
      0
    );
    const max = Math.max(0, maxOrderableQty(p) - held);
    return Math.max(0, Math.min(qty, max));
  }

  // A line that reaches 0 must LEAVE the cart. The map alone left a 0-qty row:
  // the checkout button is gated on `!lines.length`, so the sale went out with an
  // invalid line and the server rejected the WHOLE basket at payment.
  function updateQty(key: string, delta: number) {
    setLines((prev) =>
      prev
        .map((l) => (l.key === key ? { ...l, quantity: capToStock(l.productId, l.quantity + delta, key, prev) } : l))
        .filter((l) => l.quantity > 0)
    );
  }

  function setQty(key: string, qty: number) {
    setLines((prev) =>
      prev
        .map((l) => (l.key === key ? { ...l, quantity: capToStock(l.productId, qty, key, prev) } : l))
        .filter((l) => l.quantity > 0)
    );
  }

  // ---------- Offline queue (Wave 3) ----------
  // A sale must not be lost when the link drops. The queue stores product ids
  // only (the server prices it), and every item carries the clientRequestId it
  // was first sent with, so the flush can never create a second order.
  const [pending, setPending] = useState(0);
  const flushing = useRef(false);

  const refreshPending = useCallback(async () => {
    try {
      setPending(await pendingPosCount());
    } catch {
      // IndexedDB unavailable (private mode / old webview): the POS still works
      // online; it just cannot promise durability. Never block the sale for it.
    }
  }, []);

  const flushQueue = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      const items = await listPosQueue();
      for (const item of items) {
        const result = await postPosOrder({ ...item.payload, clientRequestId: item.id });
        if (result.ok) {
          await removePosOrder(item.id);
          toast.success(
            `تم إرسال طلب محفوظ order-${result.order.orderNumber} — ${formatMoney(result.order.totalAmount, currency)}`
          );
          continue;
        }
        if (result.outcome === 'retry') {
          // Network still down / server busy: keep this one AND everything
          // after it, in order. Retrying out of order would renumber the day.
          break;
        }
        // The server will never accept this payload (sold out, deleted table,
        // forbidden). Retrying forever would be a lie; surface it and drop it.
        await removePosOrder(item.id);
        toast.error(`طلب محفوظ لم يُقبل: ${result.error}`);
      }
    } finally {
      flushing.current = false;
      await refreshPending();
    }
  }, [currency, refreshPending]);

  useEffect(() => {
    // Deferred one tick: the first read must not setState inside the effect body
    // (React's cascading-render rule), and a queue read is not urgent.
    const boot = window.setTimeout(() => {
      void refreshPending();
      void flushQueue();
    }, 0);
    const onOnline = () => void flushQueue();
    window.addEventListener('online', onOnline);
    return () => {
      window.clearTimeout(boot);
      window.removeEventListener('online', onOnline);
    };
  }, [flushQueue, refreshPending]);

  // While anything is queued, poll slowly so a flaky link that never fires an
  // `online` event still drains (mobile browsers do both).
  useEffect(() => {
    if (pending <= 0) return;
    const timer = window.setInterval(() => void flushQueue(), 30_000);
    return () => window.clearInterval(timer);
  }, [pending, flushQueue]);

  async function closeDay() {
    setCloseDayBusy(true);
    try {
      const res = await fetch('/api/pos/close-day', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          // The SERVER owns the trading day (projects.day_end_hour): -1 is the
          // shift before the current one. Subtracting 24h here was wrong past
          // midnight — at 02:00 with a 03:00 boundary, now-24h is still today.
          ...(closeYesterday ? { offsetDays: -1 } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean; error?: string; summary?: typeof closeDayResult;
      } | null;
      if (!res.ok || !data?.ok) {
        toast.error(data?.error || 'فشل إغلاق اليوم');
        return;
      }
      setCloseDayResult(data.summary ?? null);
      // The close frees every open session; without this the picker still shows
      // «مفتوحة — الإجمالي X» for tables the report just said were closed.
      void loadBoard();
    } catch {
      toast.error('تعذّر الاتصال');
    } finally {
      setCloseDayBusy(false);
    }
  }

  /**
   * `method` is OPTIONAL on purpose. A dine-in order goes to the kitchen first and
   * is settled at the END (when the guest asks for the bill), so pressing «أرسل
   * إلى الطاولة» must not interrogate the cashier about cash vs. BenefitPay: the
   * order is stored unpaid and collected later from the table drawer. Every other
   * order type still pays at the counter and passes a method.
   */
  async function sendOrder(
    payment: { method: PaymentMethod; cashTendered?: number; payments?: PaymentTender[] } | null
  ) {
    const method = payment?.method;
    const cashTendered = payment?.cashTendered;
    const payments = payment?.payments;
    // Re-entrancy guard: a double-tap on a touchscreen used to mint two
    // clientRequestIds (so the server correctly created TWO sales) because the
    // sheet's buttons stayed enabled until the response landed.
    if (submitting) return;
    setSubmitting(true);
    // One id per sale ATTEMPT: a retry reuses it (idempotent), a new sale gets
    // a new one. Generated before the request so a lost response is still
    // recoverable from the queue.
    //
    // The fallback must stay a REAL v4 uuid: /api/pos/order validates the key
    // with a strict uuid regex, so the old `Date.now()-random` shape made every
    // sale 400 on browsers without crypto.randomUUID (Safari < 15.4, non-secure
    // contexts).
    const clientRequestId = newClientRequestId();
    const payload: PosQueuePayload = {
      projectId,
      type,
      tableId: type === 'dinein' ? tableId : null,
      notes: notes.trim() || undefined,
      // A split sale names its tenders instead of one method: `paymentMethod` would
      // claim a single way of paying for money that arrived two ways.
      // A split sale has several methods; a table order has none until the bill.
      ...(payments && payments.length > 1
        ? { payments }
        : method
          ? { paymentMethod: method }
          : {}),
      items: lines.map((l) => ({
        productId: l.productId,
        quantity: l.quantity,
        optionIds: l.optionIds,
      })),
    };

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueuePosOrder({ id: clientRequestId, payload, createdAt: Date.now(), attempts: 1 });
        await refreshPending();
        toast.success('لا يوجد اتصال — حُفظ الطلب وسيُرسل تلقائيًا');
        setLines([]);
        setNotes('');
        setCartOpen(false);
        setPaymentOpen(false);
        return;
      }

      const result = await postPosOrder({ ...payload, clientRequestId });
      if (!result.ok) {
        if (result.outcome === 'retry') {
          // The request may have reached the server (timeout) — the SAME id
          // makes the replay safe either way.
          await enqueuePosOrder({ id: clientRequestId, payload, createdAt: Date.now(), attempts: 1 });
          await refreshPending();
          toast.success('تعذّر إكمال الطلب — حُفظ وسيُرسل تلقائيًا');
          setLines([]);
          setNotes('');
          setCartOpen(false);
          setPaymentOpen(false);
          return;
        }
        console.error('[POS] Order creation failed', { error: result.error, type, itemCount: lines.length });
        toast.error(result.error);
        return;
      }

      toast.success(
        method
          ? `تم الطلب order-${result.order.orderNumber} — ${formatMoney(result.order.totalAmount, currency)}`
          : `أُرسل إلى الطاولة order-${result.order.orderNumber} — ${formatMoney(result.order.totalAmount, currency)} · يُحصّل لاحقًا`
      );
      setLines([]);
      setNotes('');
      setCartOpen(false);
      setPaymentOpen(false);
      // Confirmation state — shows "الطلب وصل المطبخ" banner + allows
      // repeat-last-order to restore the exact same cart in one tap.
      setLastConfirmed({
        orderId: result.order.id,
        orderNumber: result.order.orderNumber,
        totalAmount: result.order.totalAmount,
        // The server reports the change it actually recorded (it knows the rounding
        // profile); the local figure is only the fallback for an older response.
        cashChange:
          typeof result.order.change === 'number'
            ? result.order.change
            : method === 'cash' && typeof cashTendered === 'number'
              ? cashTendered - result.order.totalAmount
              : undefined,
      });
      // The table just became busy (or its total grew): refresh the picker so
      // the next sale sees the truth instead of the page-load snapshot.
      void loadBoard();
    } finally {
      setSubmitting(false);
    }
  }

  const itemCount = lines.reduce((s, l) => s + l.quantity, 0);

  // ONE props object for both carts: the desktop column and the mobile sheet
  // render the same CartPanel, and a re-listed set of twenty props is exactly
  // how the two drifted apart before.
  const cartPanelProps: ComponentProps<typeof CartPanel> = {
    lines,
    products,
    currency,
    type,
    onTypeChange: setType,
    notes,
    onNotesChange: setNotes,
    onClear: () => setLines([]),
    onRepeat: repeatLastOrder,
    repeatLoading,
    onIncrement: (key) => updateQty(key, 1),
    onDecrement: (key) => updateQty(key, -1),
    onSetQuantity: setQty,
    onAddQuantity: (key, n) => updateQty(key, n),
    onRemove: (key) => setLines((prev) => prev.filter((x) => x.key !== key)),
    onSubmit: () => {
      if (!lines.length) {
        toast.error('السلة فارغة');
        return;
      }
      // A dine-in order is not a sale yet: it is food going to a table that will
      // be settled at the END, when the guest asks for the bill. Asking «كاش أم
      // BenefitPay؟» at this point is the slowest possible moment to ask.
      if (type === 'dinein' && tableId) {
        void sendOrder(null);
        return;
      }
      setPaymentOpen(true);
    },
    submitLabel: type === 'dinein' && tableId ? 'أرسل إلى الطاولة' : undefined,
    submitHint:
      type === 'dinein' && tableId ? 'الحساب يُحصّل لاحقًا من طاولة الزبون' : undefined,
    submitting,
  };

  return (
    <div className="page page-wide page-pos">
      <div className="page-header">
      <div>
        <h1>نقطة البيع</h1>
      </div>
      {/* F7 (audit 2026-11-30): one tap to the kitchen and back — the two screens a shift
          alternates between all night had no direct link. */}
      <Link
        href="/dashboard/kitchen"
        className="flex min-h-12 shrink-0 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--color-border-strong)] px-3 text-label font-semibold text-[var(--color-text)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
      >
        <ChefHat className="h-4 w-4" />
        شاشة المطبخ
      </Link>
      <button
        type="button"
        onClick={() => {
          setCloseDayResult(null);
          // A dismissed dialog kept the box ticked, so the next close silently
          // closed YESTERDAY again (already_closed, a no-op) and today's shift
          // never closed.
          setCloseYesterday(false);
          setCloseDayOpen(true);
        }}
        className="flex min-h-12 shrink-0 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--color-border-strong)] px-3 text-label font-semibold text-[var(--color-text)] transition-colors hover:border-[var(--color-danger)] hover:text-[var(--color-danger)]"
      >
        إغلاق اليوم
      </button>
      </div>

      {/* Dine-in needs a TABLE, and the cashier has to see whether that table
          already has customers and a running total — otherwise two waiters open
          two parallel bills at one table. The picker is only shown for «طاولة»
          because a walk-in sale must not be attached to a table by accident. */}
      {type === 'dinein' && (
        <section className="mb-3" aria-label="اختيار الطاولة">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <p className="section-title mb-0">الطاولة</p>
            {tableId && boardByTable.get(tableId)?.session_id ? (
              <span className="text-caption font-semibold text-[var(--color-primary)]">
                مفتوحة — الإجمالي {formatMoney(boardByTable.get(tableId)!.total_amount, currency)}
              </span>
            ) : tableId ? (
              <span className="text-caption text-[var(--color-text-secondary)]">متاحة — بتفتح جلسة جديدة</span>
            ) : (
              <span className="text-caption text-[var(--color-text-secondary)]">
                اختر طاولة، أو اتركها فارغة لطلب بدون طاولة
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {tables.map((t) => {
              const row = boardByTable.get(t.id);
              const busy = Boolean(row?.session_id);
              const selected = tableId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setTableId(selected ? null : t.id)}
                  className={`flex min-h-12 items-center gap-1.5 rounded-[var(--radius-md)] border px-3 text-label font-bold ${
                    selected
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white'
                      : busy
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary-tint)] text-[var(--color-primary)]'
                        : 'border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text)]'
                  }`}
                >
                  <span dir="ltr">{String(t.number).padStart(2, '0')}</span>
                  {busy && row ? (
                    <span className="text-caption font-semibold" dir="ltr">
                      {formatMoney(row.total_amount, currency)}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Queued sales are visible at every width — a sale the cashier thinks is
          sent but is sitting on the device is the worst possible state. */}
      {pending > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="mb-3 flex flex-wrap items-center gap-2 rounded-[var(--radius-md)] border border-[color-mix(in_srgb,var(--color-warn)_35%,transparent)] bg-[var(--color-warn-tint)] px-3 py-2 text-label font-semibold text-[var(--color-warn)]"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {pending === 1 ? 'طلب محفوظ بانتظار الاتصال' : `${pending} طلبات محفوظة بانتظار الاتصال`}
          </span>
          <button
            type="button"
            onClick={() => void flushQueue()}
            className="ms-auto min-h-12 rounded-[var(--radius-sm)] border border-current px-3 text-label font-bold"
          >
            إرسال الآن
          </button>
        </div>
      )}

      <div data-pos-shell className="xl:grid xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start xl:gap-4">
        {/* ── Left: product grid (extracted component, wave 4 phase b) ── */}
        <PosProductGrid
          type={type}
          onTypeChange={(t) => {
            setType(t);
            // Leaving «طاولة» must drop the selection: a stale id would attach a
            // takeaway sale to somebody's open bill.
            if (t !== 'dinein') setTableId(null);
          }}
          submitting={submitting}
          query={query}
          onQueryChange={setQuery}
          onSearchKeyDown={onSearchKeyDown}
          searchRef={searchRef}
          products={filtered}
          categories={categories}
          category={category}
          onCategoryChange={setCategory}
          queryIsActive={Boolean(q)}
          currency={currency}
          onSelect={(prod) => openProduct(prod as ProductWithOptions)}
        />

        {/* ── Right: cart panel (desktop ≥1024 only) ───────────────────
            Below 1280 the cart is the summary bar + bottom sheet: at 1024 a
            360px docked column leaves ~390px for the grid — two tiles, when the
            cashier needs four. The tile grid wins until there is real room. */}
        <aside data-pos-cart aria-label="ملخص السلة" className="hidden xl:block">
          <div className="xl:sticky xl:top-0 xl:h-dvh">
            <CartPanel {...cartPanelProps} />
          </div>
        </aside>
      </div>

      {/* ── Mobile: cart (extracted component, wave 4 phase b) ───────── */}
      <PosMobileCart
        panel={cartPanelProps}
        itemCount={itemCount}
        total={total}
        currency={currency}
        submitting={submitting}
        open={cartOpen}
        onOpen={() => setCartOpen(true)}
        onClose={() => setCartOpen(false)}
      />

      {/* ── Order-confirmed banner (extracted component) ─────────────── */}
      {lastConfirmed && (
        <PosOrderConfirmed
          order={lastConfirmed}
          currency={currency}
          onDismiss={() => setLastConfirmed(null)}
          onVoid={() => setVoiding(lastConfirmed)}
        />
      )}

      {voiding && (
        <CancelOrderDialog
          orderId={voiding.orderId}
          orderNumber={voiding.orderNumber}
          onClose={() => setVoiding(null)}
          onCancelled={() => {
            setVoiding(null);
            setLastConfirmed(null);
            void loadBoard();
          }}
        />
      )}

      {/* ── Addon picker (extracted component) ───────────────────────── */}
      {picker && (
        <PosAddonPicker
          picker={picker}
          groups={pickerGroups}
          selectedOptionIds={selectedOptions}
          currency={currency}
          violation={pickerViolation}
          panelRef={pickerRef}
          onToggleOption={toggleOption}
          onConfirm={confirmOptions}
          onClose={() => setPicker(null)}
        />
      )}

      {/* ── Payment-method step (before the order is sent) ────────────── */}
      {paymentOpen && (
        <PosPaymentSheet
          total={total}
          currency={currency}
          busy={submitting}
          onSelect={(method, tendered, payments) =>
            void sendOrder({ method, cashTendered: tendered, payments })
          }
          onClose={() => setPaymentOpen(false)}
        />
      )}

      {/* F6 (audit 2026-11-30): end-of-day close — a Z-report summary, no data is deleted. */}
      {closeDayOpen && (
        <Modal title="إغلاق الكاشير (نهاية اليوم)" onClose={() => setCloseDayOpen(false)}>
          {closeDayResult ? (
            <div className="space-y-2 text-small">
              {closeDayResult.business_day && (
                <div className="mb-2 flex items-center justify-between text-caption text-[var(--color-text-secondary)]">
                  <span>يوم العمل</span>
                  <span dir="ltr" className="tabular-nums">{closeDayResult.business_day}</span>
                </div>
              )}
              {closeDayResult.already_closed && (
                <p className="mb-3 rounded-[var(--radius-md)] bg-[var(--color-warn-tint)] px-3 py-2 text-caption text-[var(--color-warn)]">
                  هذا اليوم مُغلق مسبقاً — هذه أرقام التقرير الأول، ولم تُضف مرة ثانية.
                </p>
              )}
              <div className="flex justify-between"><span>نقدي</span><span dir="ltr" className="font-bold tabular-nums">{formatMoney(closeDayResult.cash_total, currency)}</span></div>
              <div className="flex justify-between"><span>بنفت باي</span><span dir="ltr" className="font-bold tabular-nums">{formatMoney(closeDayResult.benefitpay_total, currency)}</span></div>
              {(closeDayResult.unspecified_total ?? 0) > 0 && (
                <div className="flex justify-between"><span>بدون طريقة دفع</span><span dir="ltr" className="font-bold tabular-nums">{formatMoney(closeDayResult.unspecified_total ?? 0, currency)}</span></div>
              )}
              {/* A sale voided AFTER it was paid is a refund: it leaves the cash /
                  benefitpay buckets, so the report has to show where the money went
                  or the till cannot be reconciled with the paper. */}
              {(closeDayResult.refunded_total ?? 0) > 0 && (
                <div className="flex justify-between text-[var(--color-danger)]">
                  <span>مسترجَع ({closeDayResult.refunded_count ?? 0})</span>
                  <span dir="ltr" className="font-bold tabular-nums">{formatMoney(closeDayResult.refunded_total ?? 0, currency)}</span>
                </div>
              )}
              {/* The number that must match the drawer: gross buckets MINUS the money
                  handed back. Shown even when zero, so «مسترجع 5، صافي 5» cannot be
                  read as «درج فيه صفر». */}
              {closeDayResult.net_collected !== undefined && (
                <div className="mt-1 flex justify-between border-t border-[var(--color-border)] pt-1">
                  <span className="font-bold">الصافي المحصّل</span>
                  <span dir="ltr" className="font-bold tabular-nums">{formatMoney(closeDayResult.net_collected, currency)}</span>
                </div>
              )}
              <div className="flex justify-between"><span>ملغى</span><span dir="ltr" className="font-bold tabular-nums">{closeDayResult.cancelled_count}</span></div>
              <div className="flex justify-between"><span>غير مدفوع</span><span dir="ltr" className="font-bold tabular-nums">{formatMoney(closeDayResult.unpaid_total, currency)}</span></div>
              <div className="flex justify-between border-t border-[var(--color-border)] pt-2"><span className="font-bold">صافي اليوم</span><span dir="ltr" className="font-bold tabular-nums">{formatMoney(closeDayResult.net_total, currency)}</span></div>
              <p className="text-caption text-[var(--color-text-secondary)]">أُغلقت {closeDayResult.tables_closed} طاولة. السجلات المالية محفوظة كاملة.</p>
              <div className="flex justify-end">
                <Button variant="secondary" size="sm" onClick={() => setCloseDayOpen(false)}>تم</Button>
              </div>
            </div>
          ) : (
            <>
              <p className="mb-3 text-small text-[var(--color-text-secondary)]">
                سيُنشئ تقريرًا ختاميًا لمبيعات اليوم (نقدي/بنفت باي/ملغى/غير مدفوع) ويُغلق كل الطاولات
                المفتوحة لبدء وردية جديدة. لا يُحذف أي طلب. إغلاق اليوم نفسه مرتين لا يضاعف الأرقام — يعيد التقرير الأول.
              </p>
              <label className="mb-4 flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] px-3 py-2">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-[var(--color-accent)]"
                  checked={closeYesterday}
                  onChange={(e) => setCloseYesterday(e.target.checked)}
                  disabled={closeDayBusy}
                />
                <span className="text-small">
                  أغلق <span className="font-bold">يوم أمس</span>
                  <span className="block text-caption text-[var(--color-text-secondary)]">
                    استخدمه إذا كانت الوردية تمتد بعد منتصف الليل
                  </span>
                </span>
              </label>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" size="sm" onClick={() => setCloseDayOpen(false)} disabled={closeDayBusy}>تراجع</Button>
                <Button variant="danger" size="sm" onClick={() => void closeDay()} disabled={closeDayBusy}>
                  {closeDayBusy ? 'جارٍ الإغلاق…' : 'تأكيد الإغلاق'}
                </Button>
              </div>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
