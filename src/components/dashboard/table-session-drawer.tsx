'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRightLeft, Receipt, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusChip } from '@/components/ui/status-chip';
import { createClient } from '@/lib/supabase/client';
import { sessionReleasedAutomatically } from '@/lib/table-session';
import { formatMoney } from '@/lib/utils';
import { lockBodyScroll } from '@/lib/use-body-scroll-lock';
import { Num } from '@/components/ui/money';
import { minutesSince, occupiedLabel, tableState, OCCUPANCY_LABEL } from '@/lib/floor-plan';
import type { OrderStatus, TableBoardRow } from '@/lib/types';
import { toast } from 'sonner';
import { CollectMethodDialog, type CollectMethod } from '@/components/dashboard/collect-method-dialog';
import { buildBenefitPayPayload } from '@/lib/benefitpay';
import { splitGuestBills } from '@/lib/unpaid-debts';

type SessionOrder = {
  id: string;
  order_number: number;
  status: OrderStatus;
  total_amount: number;
  paid_at: string | null;
  created_at: string;
  /** H5 (audit 2026-11-30): the guest name the customer chose at a shared table. */
  guest_label: string | null;
  /** Device-scoped identity — the split-bill key that keeps two «أحمد»s apart. */
  guest_id: string | null;
  /** F1 (audit 2026-11-30): the lines behind that order — what the customer actually ordered. */
  order_items?: SessionOrderItem[] | null;
};

type SessionOrderItem = {
  id: string;
  quantity: number;
  product_name: string;
  unit_price: number;
  notes: string | null;
  addons: { name: string; price?: number }[] | null;
};

/**
 * The bill's payment QR (ADR 0008).
 *
 * The amount is GENERATED, never typed: the customer scans it from the staff
 * phone, so this component never renders on the customer side. It is rebuilt
 * whenever the unpaid total changes — a stale amount is a wrong charge.
 * No IBAN or a non-BHD store renders nothing at all (cash as before).
 */
function BenefitPayQr({
  iban,
  amount,
  currency,
}: {
  iban: string;
  amount: number;
  currency: string;
}) {
  // Keyed by the exact inputs: a stale render is ignored instead of being
  // cleared by a synchronous setState inside the effect (the repo's
  // react-hooks/set-state-in-effect rule, and a wasted render anyway).
  const key = `${iban}|${amount}|${currency}`;
  const [qr, setQr] = useState<{ key: string; url: string | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const payload = buildBenefitPayPayload(iban, amount, currency);
        // Lazy: the POS page must not carry the QR encoder until a bill opens.
        const QRCode = (await import('qrcode')).default;
        const url = await QRCode.toDataURL(payload, {
          width: 320,
          margin: 1,
          color: { dark: '#17191F', light: '#FFFFFF' },
        });
        if (!cancelled) setQr({ key, url });
      } catch {
        if (!cancelled) setQr({ key, url: null });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [iban, amount, currency, key]);

  const current = qr?.key === key ? qr : null;
  const dataUrl = current?.url ?? null;
  const failed = Boolean(current && current.url === null);

  return (
    <section
      aria-label="رمز الدفع"
      className="border-b border-[var(--color-border)] px-4 py-3"
    >
      <div className="flex items-center gap-3">
        <div className="flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-sm)] bg-white p-1">
          {dataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- a client-generated data URL; next/image cannot optimise it
            <img
              src={dataUrl}
              alt={`رمز دفع ${formatMoney(amount, currency)}`}
              width={112}
              height={112}
            />
          ) : (
            <span className="text-caption text-[var(--color-text-muted)]">
              {failed ? 'تعذّر توليد الرمز' : '…'}
            </span>
          )}
        </div>
        <div className="min-w-0">
          <p className="text-caption text-[var(--color-text-secondary)]">امسح للدفع عبر BenefitPay</p>
          <p className="mt-0.5 text-h3 font-bold text-[var(--color-text)]" dir="ltr">
            {formatMoney(amount, currency)}
          </p>
          <p className="mt-1 text-caption text-[var(--color-text-muted)]">
            المبلغ محدد — لا يحتاج الزبون كتابته
          </p>
        </div>
      </div>
    </section>
  );
}

/**
 * «لوحة الجلسة» — what a staff member opens when they tap a table.
 *
 * One screen, three answers: which orders make up this seating, how much of it
 * is paid, and the two actions that end it (collect / close). The totals shown
 * are the ones `table_board()` computed on the server; the list is fetched here
 * only to name the orders. Money is never summed in JS for a decision.
 *
 * Closing is the ONLY way a table becomes free (owner decision 2026-10-23).
 * With active orders the modal demands a reason — the RPC refuses a forced
 * close without one, so this UI mirrors a database rule rather than inventing
 * a softer one.
 */
export function TableSessionDrawer({
  row,
  tables = [],
  currency,
  benefitPayIban,
  onClose,
  onChanged,
}: {
  row: TableBoardRow;
  /** The whole board — the transfer dialog lists the other tables from it. */
  tables?: TableBoardRow[];
  currency: string;
  /** projects.iban — null = cash only, no QR block (ADR 0008). */
  benefitPayIban: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [orders, setOrders] = useState<SessionOrder[]>([]);
  const [loading, setLoading] = useState(Boolean(row.session_id));
  const [busy, setBusy] = useState(false);
  /** Which amount is being collected, and therefore what the method dialog title says. */
  const [collectFor, setCollectFor] = useState<
    | { kind: 'session' }
    | { kind: 'order'; orderId: string; amount: number }
    | { kind: 'guest'; label: string; orderIds: string[]; amount: number }
    | null
  >(null);
  const [closing, setClosing] = useState(false);
  // Transfer (2026-12-16): move the open session to another table, or merge it
  // into the target's open session. Staff only, and the DB is the boundary.
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferTo, setTransferTo] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [now, setNow] = useState<number | null>(null);

  const state = tableState(row);

  const load = useCallback(async () => {
    if (!row.session_id) {
      setOrders([]);
      setLoading(false);
      return;
    }
    const supabase = createClient();
    const { data, error } = await supabase
      .from('orders')
      .select('id, order_number, status, total_amount, paid_at, created_at, guest_id, guest_label, order_items(id, quantity, product_name, unit_price, notes, addons)')
      .eq('session_id', row.session_id)
      .is('service_type', null)
      .neq('status', 'cancelled')
      .order('created_at');
    if (error) {
      toast.error('ما قدرنا نقرأ طلبات الطاولة');
    }
    setOrders((data ?? []) as SessionOrder[]);
    setLoading(false);
  }, [row.session_id]);

  useEffect(() => {
    // Deferred one tick: a synchronous setState inside an effect is the
    // cascading render `react-hooks/set-state-in-effect` rejects, and the
    // orders are a network read anyway.
    const id = setTimeout(() => void load(), 0);
    return () => clearTimeout(id);
  }, [load]);

  // The duration chip must not be computed during render: the server clock and
  // the browser's differ (React #418), so it fills in after mount.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    const first = setTimeout(() => setNow(Date.now()), 0);
    return () => {
      clearInterval(id);
      clearTimeout(first);
    };
  }, []);

  /**
   * F1 (audit 2026-11-30): the bill as plain text, so the cashier can paste it into WhatsApp
   * or print it. Built from the rows on screen — no extra query, no second source of truth.
   */
  async function copyBill() {
    const lines: string[] = [`فاتورة طاولة ${row.number}`, '—'.repeat(18)];
    for (const o of orders) {
      const guest = o.guest_label?.trim() ? ` · ${o.guest_label.trim()}` : '';
      lines.push(`#${o.order_number}${guest} — ${formatMoney(o.total_amount, currency)}`);
      for (const item of o.order_items ?? []) {
        const addons = item.addons?.length ? ` (${item.addons.map((a) => a.name).join(' · ')})` : '';
        lines.push(
          `   ${item.quantity}× ${item.product_name}${addons} — ${formatMoney(
            Number(item.unit_price) * item.quantity,
            currency
          )}`
        );
      }
    }
    lines.push('—'.repeat(18));
    lines.push(`الإجمالي: ${formatMoney(row.total_amount, currency)}`);
    lines.push(`مدفوع: ${formatMoney(row.paid_amount, currency)}`);
    lines.push(`غير مدفوع: ${formatMoney(unpaid, currency)}`);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast.success('نسخنا الفاتورة');
    } catch {
      toast.error('ما قدرنا ننسخ — انسخها يدويًا من الشاشة');
    }
  }

  async function collect(method: CollectMethod, tendered?: number) {
    if (!row.session_id) return;
    setBusy(true);
    const supabase = createClient();
    const { data, error } = await supabase.rpc('collect_table_session', {
      p_session_id: row.session_id,
      p_payment_method: method,
      // PROD-03: NULL = exact amount (the pre-2026-12-31 behaviour).
      p_tendered: tendered ?? null,
    });
    setBusy(false);
    setCollectFor(null);
    if (error) {
      toast.error(
        error.message.includes('NOT_AUTHORIZED')
          ? 'ما عندك صلاحية'
          : error.message.includes('SHORT_TENDER')
            ? 'المبلغ المستلم أقل من المستحق'
            : 'فشل التحصيل'
      );
      return;
    }
    const marked = Number((data as { marked?: number } | null)?.marked ?? 0);
    toast.success(marked > 0 ? `تم تحصيل ${marked} طلب` : 'كل الطلبات محصّلة');
    await load();
    if (await sessionReleasedAutomatically(supabase, row.session_id)) {
      toast.success('اكتمل الحساب — الطاولة صارت متاحة');
    }
    onChanged();
  }

  /**
   * Collect ONE order. The session total is derived from rows, so this is also
   * how a customer pays their own order in cash without settling the table.
   */
  async function payOrder(orderId: string, method: CollectMethod) {
    setBusy(true);
    const supabase = createClient();
    const { data, error } = await supabase.rpc('mark_order_paid', {
      p_order_id: orderId,
      p_payment_method: method,
    });
    setBusy(false);
    setCollectFor(null);
    if (error) {
      toast.error(error.message.includes('NOT_AUTHORIZED') ? 'ما عندك صلاحية' : 'فشل تحصيل الطلب');
      return;
    }
    const already = Boolean((data as { already_paid?: boolean } | null)?.already_paid);
    toast.success(already ? 'الطلب مدفوع أصلًا' : 'تم تحصيل الطلب');
    await load();
    if (await sessionReleasedAutomatically(supabase, row.session_id)) {
      toast.success('اكتمل الحساب — الطاولة صارت متاحة');
    }
    onChanged();
  }

  /** Collect one person's unpaid orders (the split-bill row). */
  async function payOrders(orderIds: string[], method: CollectMethod, label: string) {
    setBusy(true);
    const supabase = createClient();
    let paid = 0;
    let failed = 0;
    for (const orderId of orderIds) {
      const { error } = await supabase.rpc('mark_order_paid', {
        p_order_id: orderId,
        p_payment_method: method,
      });
      if (error) failed += 1;
      else paid += 1;
    }
    setBusy(false);
    setCollectFor(null);
    if (failed > 0) {
      toast.error(`تحصّل ${paid} وفشل ${failed} — حدّث وحاول مرة ثانية`);
    } else {
      toast.success(`تم تحصيل حساب ${label}`);
    }
    await load();
    // The DB releases a settled table that asked for its bill (migration
    // 20261229090000). Say so: otherwise the cashier sees the drawer's own rows
    // and assumes a staff close is still needed.
    const released = await sessionReleasedAutomatically(supabase, row.session_id);
    if (released) toast.success('اكتمل الحساب — الطاولة صارت متاحة');
    onChanged();
  }

  /** The other active tables this session can move to. */
  const transferTargets = tables.filter(
    (t) => t.table_id !== row.table_id && t.is_active
  );

  async function submitTransfer() {
    if (!row.session_id || !transferTo) return;
    setBusy(true);
    const supabase = createClient();
    const { data, error } = await supabase.rpc('transfer_table_session', {
      p_session_id: row.session_id,
      p_to_table_id: transferTo,
    });
    setBusy(false);
    if (error) {
      const m = error.message;
      if (m.includes('SESSION_NOT_FOUND')) toast.error('الجلسة لم تعد موجودة — حدّث اللوحة');
      else if (m.includes('SESSION_CLOSED')) toast.error('هذه الجلسة مغلقة');
      else if (m.includes('SAME_TABLE')) toast.error('اختر طاولة أخرى');
      else if (m.includes('TABLE_NOT_FOUND')) toast.error('الطاولة الوجهة غير موجودة');
      else if (m.includes('NOT_AUTHORIZED') || error.code === '42501') toast.error('ما عندك صلاحية');
      else toast.error('فشل النقل');
      return;
    }
    const res = (data ?? {}) as { merged?: boolean };
    const target = tables.find((t) => t.table_id === transferTo);
    const num = target ? String(target.number).padStart(2, '0') : '';
    toast.success(
      res.merged
        ? `اندمجت الجلسة في طاولة ${num} — الفاتورة صارت واحدة`
        : `نُقلت الجلسة إلى طاولة ${num}`
    );
    setTransferOpen(false);
    onChanged();
    onClose();
  }

  async function submitClose(force: boolean) {
    if (!row.session_id) return;
    if (force && reason.trim().length < 3) {
      setReasonError('اكتب سببًا واضحًا (3 أحرف على الأقل)');
      return;
    }
    setBusy(true);
    const supabase = createClient();
    const { error } = await supabase.rpc('close_table_session', {
      p_session_id: row.session_id,
      p_reason: reason.trim() || null,
      p_force: force,
    });
    setBusy(false);

    if (error) {
      if (error.message.includes('REASON_REQUIRED')) {
        setReasonError('السبب مطلوب عند وجود طلبات نشطة أو مبالغ غير مدفوعة');
        return;
      }
      if (error.message.includes('TABLE_HAS_OPEN_ITEMS')) {
        // The row was stale (an order landed after the drawer loaded): the DB
        // now names the active count and the unpaid amount — refresh so the
        // cashier can collect instead of reading a generic failure.
        toast.error('الطاولة فيها طلبات أو مبالغ لسه مفتوحة — حصّلها أول');
        await load();
        return;
      }
      if (error.message.includes('NOT_AUTHORIZED')) {
        toast.error('ما عندك صلاحية إغلاق الطاولة');
        return;
      }
      toast.error('فشل إغلاق الطاولة');
      return;
    }

    toast.success(`طاولة ${row.number} صارت متاحة`);
    onChanged();
    onClose();
  }

  const unpaid = row.unpaid_amount;
  const bills = splitGuestBills(orders, currency);
  const hasActive = row.active_orders > 0;
  // A close that hides money must be deliberate: unpaid delivered orders vanish
  // from table_board the instant the session closes, so they demand the same
  // forced reason as active orders.
  const needsReason = hasActive || unpaid > 0;

  // The drawer declared role="dialog" aria-modal="true" but never locked the page,
  // never took focus and never trapped Tab — its onKeyDown only fired when focus
  // was ALREADY inside, and nothing put it there. A keyboard user was left on the
  // table card behind an aria-modal overlay.
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  // The drawer OWNS two nested dialogs («إغلاق الطاولة» and «طريقة التحصيل»).
  // Its document-level Escape was unconditional and, with `[]` deps, blind to
  // both: Escape inside the reason prompt closed the whole drawer and threw the
  // typed reason away.
  const nestedOpenRef = useRef(false);
  useEffect(() => {
    nestedOpenRef.current = closing || collectFor !== null || transferOpen;
  }, [closing, collectFor, transferOpen]);

  useEffect(() => {
    const release = lockBodyScroll();
    const opener = document.activeElement as HTMLElement | null;
    const raf = requestAnimationFrame(() => panelRef.current?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // A nested dialog is on top of us: it handles its own Escape (and its
        // own stopPropagation); closing the drawer here would discard its state.
        if (nestedOpenRef.current) return;
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      if (nestedOpenRef.current) return; // let the nested dialog keep its own focus
      const el = panelRef.current;
      if (!el) return;
      const nodes = el.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (!nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      const outside = !el.contains(active);
      if (e.shiftKey && (active === first || active === el || outside)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && (active === last || outside)) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKey);
      release();
      opener?.focus?.();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="animate-slide-up flex max-h-dvh w-full flex-col overflow-hidden rounded-t-[14px] bg-[var(--color-surface)] pb-safe-bottom shadow-float sm:max-h-[85vh] sm:max-w-lg sm:rounded-[var(--radius-lg)] sm:pb-0"
      >
        <header className="flex items-start justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3">
          <div>
            <h2 id="session-title" className="text-h2">
              طاولة {String(row.number).padStart(2, '0')}
              {row.zone ? <span className="text-caption font-normal text-[var(--color-text-secondary)]"> · {row.zone}</span> : null}
            </h2>
            <p className="mt-0.5 text-caption text-[var(--color-text-secondary)]">
              {row.session_id ? OCCUPANCY_LABEL[state] : 'لا توجد جلسة مفتوحة'}
              {row.session_id && now !== null && row.opened_at
                ? ` · منذ ${occupiedLabel(minutesSince(row.opened_at, now))}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-12 w-12 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-sunken)]"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        {row.session_id ? (
          <>
            <div className="grid grid-cols-3 gap-2 border-b border-[var(--color-border)] px-4 py-3">
              <Metric label="الإجمالي" value={formatMoney(row.total_amount, currency)} />
              <Metric label="مدفوع" value={formatMoney(row.paid_amount, currency)} tone="success" />
              <Metric label="غير مدفوع" value={formatMoney(unpaid, currency)} tone={unpaid > 0 ? 'warn' : undefined} />
            </div>

            {benefitPayIban && unpaid > 0 && currency === 'BHD' && (
              <BenefitPayQr iban={benefitPayIban} amount={unpaid} currency={currency} />
            )}

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
              {bills.length > 1 && (
                <>
                  <p className="section-title">تقسيم الحساب</p>
                  <ul className="mb-4 space-y-1.5">
                    {bills.map((bill) => (
                      <li
                        key={bill.key}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-label font-bold">{bill.label}</p>
                          <p
                            className={`text-caption font-semibold ${
                              bill.unpaid > 0
                                ? 'text-[var(--color-warn)]'
                                : 'text-[var(--color-success)]'
                            }`}
                          >
                            {bill.ordersCount === 1 ? 'طلب واحد' : `${bill.ordersCount} طلبات`}
                            {' · '}
                            {bill.unpaid > 0
                              ? `عليه ${formatMoney(bill.unpaid, currency)}`
                              : 'مدفوع'}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold tabular-nums">
                            {formatMoney(bill.total, currency)}
                          </span>
                          {bill.unpaid > 0 && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                setCollectFor({
                                  kind: 'guest',
                                  label: bill.label,
                                  orderIds: bill.unpaidOrderIds,
                                  amount: bill.unpaid,
                                })
                              }
                              className="min-h-12 rounded-full border border-[var(--color-border-strong)] px-3 text-caption font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-sunken)] disabled:opacity-50"
                            >
                              تحصيل
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              <p className="section-title">طلبات الجلسة ({row.orders_count})</p>
              {loading ? (
                <p className="py-6 text-center text-sm text-[var(--color-text-secondary)]">نجيب الطلبات…</p>
              ) : orders.length === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--color-text-secondary)]">
                  لا توجد طلبات بعد على هذه الجلسة.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {orders.map((o) => (
                    <li
                      key={o.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="text-label font-bold" dir="ltr">
                          #{o.order_number}
                        </span>
                        <StatusChip status={o.status} />
                        {o.guest_label?.trim() ? (
                          <span
                            className="max-w-[9rem] truncate rounded-full bg-[var(--color-surface-sunken)] px-2 py-0.5 text-caption font-semibold text-[var(--color-text-secondary)]"
                            title={o.guest_label}
                          >
                            {o.guest_label}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2">
                        {o.paid_at ? (
                          <span className="text-caption font-semibold text-[var(--color-success)]">مدفوع</span>
                        ) : o.status !== 'cancelled' ? (
                          <button
                            type="button"
                            onClick={() =>
                              setCollectFor({ kind: 'order', orderId: o.id, amount: o.total_amount })
                            }
                            disabled={busy}
                            className="min-h-12 rounded-full border border-[var(--color-border-strong)] px-3 text-caption font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-sunken)]"
                          >
                            تحصيل
                          </button>
                        ) : null}
                        <span className="text-sm font-semibold tabular-nums" dir="ltr">
                          {formatMoney(o.total_amount, currency)}
                        </span>
                      </div>
                      {/* F1 (audit 2026-11-30): the drawer used to show order numbers and totals
                          only, so splitting a shared bill was guesswork. Each line now names the
                          item, its add-ons, its own note and its line total. */}
                      {o.order_items && o.order_items.length > 0 ? (
                        <ul className="mt-1.5 w-full basis-full space-y-0.5 border-t border-dashed border-[var(--color-border)] pt-1.5">
                          {o.order_items.map((item) => (
                            <li key={item.id} className="flex items-start justify-between gap-2 text-caption">
                              <span className="min-w-0 text-[var(--color-text-secondary)]">
                                <Num>{item.quantity}</Num>× {item.product_name}
                                {item.addons && item.addons.length > 0 ? (
                                  <span className="opacity-80"> · {item.addons.map((a) => a.name).join(' · ')}</span>
                                ) : null}
                                {item.notes?.trim() ? (
                                  <span className="block opacity-70">«{item.notes}»</span>
                                ) : null}
                              </span>
                              <span className="shrink-0 tabular-nums text-[var(--color-text)]" dir="ltr">
                                {formatMoney(Number(item.unit_price) * item.quantity, currency)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <footer className="flex flex-wrap gap-2 border-t border-[var(--color-border)] px-4 py-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setCollectFor({ kind: 'session' })}
                disabled={busy || unpaid <= 0}
              >
                <Receipt className="h-4 w-4" />
                تحصيل {unpaid > 0 ? formatMoney(unpaid, currency) : ''}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void copyBill()}
                disabled={busy || orders.length === 0}
              >
                نسخ الفاتورة
              </Button>
              {transferTargets.length > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setTransferTo(null);
                    setTransferOpen(true);
                  }}
                  disabled={busy}
                >
                  <ArrowRightLeft className="h-4 w-4" />
                  نقل إلى طاولة
                </Button>
              )}
              <Button variant="danger" size="sm" onClick={() => setClosing(true)} disabled={busy}>
                إغلاق الطاولة
              </Button>
            </footer>
          </>
        ) : (
          <div className="px-4 py-8 text-center">
            <p className="text-sm text-[var(--color-text-secondary)]">
              {row.is_active
                ? 'هذي الطاولة متاحة — أول طلب من باركودها يفتح جلسة تلقائيًا.'
                : 'هذي الطاولة موقوفة — لا تظهر في قائمة العملاء ولا تقبل طلبات.'}
            </p>
            <Button className="mt-4" variant="secondary" size="sm" onClick={onClose}>
              تم
            </Button>
          </div>
        )}
      </div>

      {closing && (
        <div
          className="fixed inset-0 z-[var(--z-modal-backdrop)] flex items-end justify-center bg-black/50 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="close-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setClosing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setClosing(false);
          }}
        >
          <form
            className="w-full max-w-md rounded-t-[14px] bg-[var(--color-surface)] p-4 pb-safe-bottom sm:rounded-[var(--radius-lg)] sm:pb-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submitClose(needsReason);
            }}
          >
            <h3 id="close-title" className="text-h2">
              إغلاق طاولة {row.number}
            </h3>
            {needsReason ? (
              <p className="mt-2 rounded-[var(--radius-md)] border border-[var(--color-warn)] bg-[var(--color-warn-tint)] px-3 py-2 text-sm text-[var(--color-warn)]">
                {hasActive && unpaid > 0
                  ? `فيها ${row.active_orders} طلب لم يُسلَّم، و${formatMoney(unpaid, currency)} غير مدفوعة.`
                  : hasActive
                    ? `فيها ${row.active_orders} طلب لم يُسلَّم بعد. الإغلاق لا يلغي الطلبات — المطبخ يظل يشوفها.`
                    : `فيها ${formatMoney(unpaid, currency)} غير مدفوعة — حصّل أولًا أو اكتب السبب.`}
              </p>
            ) : (
              <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
                كل الطلبات مسلّمة ومحصّلة. تقدر تضيف سببًا اختياريًا للسجل.
              </p>
            )}
            {unpaid > 0 && (
              <p className="mt-2 text-caption text-[var(--color-text-secondary)]">
                المبلغ يظل مستحقًا بعد الإغلاق — تلقاه في «المستحقات» وتقدر تحصّله لاحقًا.
              </p>
            )}

            <label className="label mt-3" htmlFor="close-reason">
              سبب الإغلاق {needsReason ? '(إلزامي)' : '(اختياري)'}
            </label>
            <textarea
              id="close-reason"
              className={`textarea ${reasonError ? 'input-error' : ''}`}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setReasonError('');
              }}
              maxLength={200}
              aria-invalid={Boolean(reasonError)}
              aria-describedby={reasonError ? 'close-reason-error' : undefined}
              placeholder={needsReason ? 'مثال: الزبون خرج قبل التقديم' : 'مثال: انتهت الجلسة'}
            />
            {reasonError && (
              <p id="close-reason-error" role="alert" className="error-text">
                {reasonError}
              </p>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              {unpaid > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setClosing(false);
                    setCollectFor({ kind: 'session' });
                  }}
                >
                  تحصيل {formatMoney(unpaid, currency)} أولًا
                </Button>
              )}
              <Button type="submit" variant="danger" size="sm" disabled={busy}>
                {needsReason ? 'أغلق رغم ذلك' : 'إغلاق الطاولة'}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setClosing(false)}>
                رجوع
              </Button>
            </div>
          </form>
        </div>
      )}

      {transferOpen && (
        <div
          className="fixed inset-0 z-[var(--z-modal-backdrop)] flex items-end justify-center bg-black/50 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="transfer-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTransferOpen(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setTransferOpen(false);
          }}
        >
          <form
            className="flex max-h-dvh w-full max-w-md flex-col rounded-t-[14px] bg-[var(--color-surface)] p-4 pb-safe-bottom sm:rounded-[var(--radius-lg)] sm:pb-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submitTransfer();
            }}
          >
            <h3 id="transfer-title" className="text-h2">
              نقل طاولة {String(row.number).padStart(2, '0')}
            </h3>
            <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
              اختر الطاولة الوجهة. طاولة فارغة → تنتقل نفس الجلسة والفاتورة. طاولة مشغولة → تُدمج
              الجلستان بفاتورة واحدة.
            </p>
            <ul className="mt-3 min-h-0 flex-1 space-y-1.5 overflow-y-auto">
              {transferTargets.map((t) => (
                <li key={t.table_id}>
                  <label
                    className={`flex min-h-12 cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-md)] border px-3 py-2 ${
                      transferTo === t.table_id
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary-tint)]'
                        : 'border-[var(--color-border)]'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="transfer-target"
                        value={t.table_id}
                        checked={transferTo === t.table_id}
                        onChange={() => setTransferTo(t.table_id)}
                        className="h-4 w-4 accent-[var(--color-primary)]"
                      />
                      <span className="text-sm font-bold">
                        طاولة {String(t.number).padStart(2, '0')}
                        {t.zone ? (
                          <span className="text-caption font-normal text-[var(--color-text-secondary)]">
                            {' '}
                            · {t.zone}
                          </span>
                        ) : null}
                      </span>
                    </span>
                    <span
                      className={`text-caption font-semibold ${
                        t.session_id
                          ? 'text-[var(--color-warn)]'
                          : 'text-[var(--color-success)]'
                      }`}
                    >
                      {t.session_id ? 'مشغولة — تُدمج' : 'فارغة'}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="submit" variant="primary" size="sm" disabled={!transferTo || busy}>
                {busy ? 'جاري النقل…' : 'نقل'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setTransferOpen(false)}
              >
                رجوع
              </Button>
            </div>
          </form>
        </div>
      )}

      {collectFor ? (
        <CollectMethodDialog
          total={formatMoney(
            collectFor.kind === 'session' ? unpaid : collectFor.amount,
            currency
          )}
          totalAmount={collectFor.kind === 'session' ? unpaid : collectFor.amount}
          allowTender={collectFor.kind === 'session'}
          busy={busy}
          onPick={(method, tendered) => {
            if (collectFor.kind === 'session') void collect(method, tendered);
            else if (collectFor.kind === 'order') void payOrder(collectFor.orderId, method);
            else void payOrders(collectFor.orderIds, method, collectFor.label);
          }}
          onClose={() => setCollectFor(null)}
        />
      ) : null}
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: string; tone?: 'success' | 'warn' }) {
  const colour =
    tone === 'success'
      ? 'text-[var(--color-success)]'
      : tone === 'warn'
        ? 'text-[var(--color-warn)]'
        : 'text-[var(--color-text)]';
  return (
    <div>
      <p className="text-caption text-[var(--color-text-secondary)]">{label}</p>
      {/* dir=ltr keeps «2.700 BHD» in order, but its `start` is then the LEFT edge —
          under an RTL label that sits right. text-end re-aligns the pair. */}
      <p className={`text-end text-sm font-bold tabular-nums ${colour}`} dir="ltr">
        {value}
      </p>
    </div>
  );
}
