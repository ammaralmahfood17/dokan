'use client';

import { useEffect, useRef, useState } from 'react';
import { FileText, Minus, Plus, X } from 'lucide-react';
import { Num, Money } from '@/components/ui/money';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { lockBodyScroll } from '@/lib/use-body-scroll-lock';
import { STATUS_STEPS } from '@/lib/order-filters';
import { ORDER_STATUS_LABELS, ORDER_TYPE_LABELS, type OrderItemOption } from '@/lib/types';
import { PAYMENT_METHOD_LABELS } from '@/components/pos/types';
import {
  formatOrderDateTime,
  orderItemCount,
} from '@/components/dashboard/orders/order-card';
import type { OrderRow } from '@/components/dashboard/orders/use-orders-feed';

/**
 * Order detail — a bottom sheet, because the list row is a tap target on a
 * tablet held in one hand and the detail is a read, not a destination.
 *
 * READ ONLY on purpose: status changes come from the kitchen screen
 * (`advance_order_status`), so this sheet never writes and the stepper only
 * reflects the process order.
 *
 * The sheet owns its Escape handling, body-scroll lock and focus return —
 * the same contract as the app's Modal, with the bottom-anchored shape the
 * operations screens use.
 */
export function OrderDetailSheet({
  order,
  currency,
  onClose,
  onEdited,
}: {
  order: OrderRow;
  currency: string;
  onClose: () => void;
  /** F3: called after a successful edit so the list re-reads the order. */
  onEdited?: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  // F3 (audit 2026-11-30): quantity editing, only while the order is still movable.
  // A paid order is already refused by the database (PAID_ORDER_NOT_EDITABLE);
  // showing the editor anyway made the cashier discover the rule by hitting it.
  const paid = Boolean(order.paid_at);
  const editable =
    !paid &&
    (order.status === 'pending' || order.status === 'preparing' || order.status === 'ready');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, number>>({});
  // Phase 4b: split mode. Separate from `editing` on purpose — one mode changes what
  // the order IS, the other moves part of it onto a second check, and mixing the two
  // steppers in one screen is how a cashier moves the wrong lines.
  const [splitting, setSplitting] = useState(false);
  const [splitQty, setSplitQty] = useState<Record<string, number>>({});
  const totalQty = (order.order_items ?? []).reduce((s, i) => s + i.quantity, 0);
  const splittable = editable && totalQty >= 2;

  async function split() {
    const items = Object.entries(splitQty)
      .filter(([, quantity]) => quantity > 0)
      .map(([orderItemId, quantity]) => ({ orderItemId, quantity }));
    if (!items.length) {
      setSplitting(false);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/pos/order/${order.id}/split`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      const data = (await res.json().catch(() => null)) as
        | { error?: string; order_number?: number }
        | null;
      if (!res.ok) {
        toast.error(data?.error || 'فشل تقسيم الفاتورة');
        return;
      }
      toast.success(`فاتورة جديدة رقم #${data?.order_number ?? ''}`);
      setSplitting(false);
      onEdited?.();
      onClose();
    } catch {
      toast.error('تعذّر الاتصال');
    } finally {
      setSaving(false);
    }
  }

  function enterEdit() {
    const init: Record<string, number> = {};
    for (const item of order.order_items ?? []) init[item.id] = item.quantity;
    setDrafts(init);
    setEditing(true);
  }

  async function save() {
    const items = (order.order_items ?? [])
      .map((item) => ({ orderItemId: item.id, quantity: drafts[item.id] ?? item.quantity }))
      .filter((i) => i.quantity !== (order.order_items ?? []).find((x) => x.id === i.orderItemId)?.quantity);
    if (!items.length) { setEditing(false); return; }
    setSaving(true);
    try {
      const res = await fetch(`/api/pos/order/${order.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string; result?: { payment_owed?: number } } | null;
      if (!res.ok) { toast.error(data?.error || 'فشل التعديل'); return; }
      const owed = data?.result?.payment_owed ?? 0;
      toast.success(owed > 0 ? 'حُفظ التعديل — يوجد فرق مستحق للدفع' : 'حُفظ التعديل');
      setEditing(false);
      onEdited?.();
    } catch {
      toast.error('تعذّر الاتصال');
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      // The sheet declared aria-modal="true" and moved focus to the close button,
      // but nothing stopped Tab from walking onto the list behind it.
      if (e.key !== 'Tab') return;
      const nodes = panelRef.current?.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (!nodes || !nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      const outside = !panelRef.current?.contains(active);
      if (e.shiftKey && (active === first || outside)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && (active === last || outside)) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const unlockBody = lockBodyScroll();
    const opener = document.activeElement as HTMLElement | null;
    // Deferred a frame: the panel is not painted yet when the effect runs.
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 0);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.clearTimeout(focusTimer);
      unlockBody();
      opener?.focus?.();
    };
  }, []);

  const stepIndex = STATUS_STEPS.indexOf(order.status);

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-detail-title"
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
        className="flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[var(--radius-xl)] bg-[var(--color-surface)] shadow-float sm:max-w-lg sm:rounded-[var(--radius-lg)]"
      >
        <header className="flex items-start justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="order-detail-title" className="text-h3 font-bold text-[var(--color-text)]">
                طلب <Num>#{order.order_number}</Num>
              </h2>
              <StatusBadge status={order.status} />
            </div>
            <p className="mt-0.5 text-small text-[var(--color-text-secondary)]">
              {order.tables ? (
                <>
                  طاولة <Num>{order.tables.number}</Num>
                </>
              ) : (
                ORDER_TYPE_LABELS[order.type]
              )}
              {order.guest_label ? (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="font-bold text-[var(--color-text)]">{order.guest_label}</span>
                </>
              ) : null}
              <span aria-hidden="true"> · </span>
              <Num>{formatOrderDateTime(order.created_at)}</Num>
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-sunken)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-small text-[var(--color-text-secondary)]">
              <Num>{orderItemCount(order)}</Num> صنف
            </span>
            <Money
              amount={Number(order.total_amount)}
              currency={currency}
              className="text-h3 font-bold text-[var(--color-text)]"
            />
          </div>

          {/* Read-only stepper — يعكس تسلسل العملية الحقيقية */}
          {order.status !== 'cancelled' ? (
            <div className="mt-4">
              <div className="flex items-center gap-1" dir="ltr">
                {STATUS_STEPS.map((step, i) => {
                  const done = i < stepIndex;
                  const active = i === stepIndex;
                  return (
                    <div key={step} className="flex flex-1 items-center gap-1 last:flex-none">
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                          done
                            ? 'bg-[var(--color-success)]'
                            : active
                              ? 'bg-[var(--color-ink)]'
                              : 'bg-[var(--color-border-strong)]'
                        }`}
                      />
                      {i < STATUS_STEPS.length - 1 && (
                        <span
                          className={`h-0.5 flex-1 rounded ${
                            i < stepIndex ? 'bg-[var(--color-success)]' : 'bg-[var(--color-border-strong)]'
                          }`}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="mt-1.5 text-caption font-semibold text-[var(--color-text-secondary)]">
                {ORDER_STATUS_LABELS[order.status]}
              </p>
            </div>
          ) : (
            <p className="mt-4 text-caption font-bold text-[var(--color-danger)]">
              {ORDER_STATUS_LABELS.cancelled}
            </p>
          )}

          {/* M10 (audit 2026-11-30): payment_method was stored on every POS sale but never
              rendered anywhere, so the merchant could not reconcile cash against BenefitPay. */}
          {order.payment_method ? (
            <p className="mt-3 flex items-center justify-between rounded-[var(--radius-md)] bg-[var(--color-surface-sunken)] px-3 py-2 text-caption font-semibold">
              <span className="text-[var(--color-text-secondary)]">طريقة الدفع</span>
              <span className="text-[var(--color-text)]">
                {(PAYMENT_METHOD_LABELS as Record<string, string>)[order.payment_method] ?? order.payment_method}
              </span>
            </p>
          ) : null}

          {order.order_items && order.order_items.length > 0 ? (
            <ul className="mt-4 divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
              {order.order_items.map((item) => (
                <li key={item.id} className="flex items-start justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-small font-semibold text-[var(--color-text)]">
                      {editing ? (
                        <span className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            aria-label="إنقاص الكمية"
                            onClick={() => setDrafts((d) => ({ ...d, [item.id]: Math.max(0, (d[item.id] ?? item.quantity) - 1) }))}
                            className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--color-border-strong)] text-[var(--color-text)]"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <Num className="min-w-[2ch] text-center">{drafts[item.id] ?? item.quantity}</Num>
                          <button
                            type="button"
                            aria-label="زيادة الكمية"
                            onClick={() => setDrafts((d) => ({ ...d, [item.id]: Math.min(99, (d[item.id] ?? item.quantity) + 1) }))}
                            className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--color-border-strong)] text-[var(--color-text)]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                          <span className="text-[var(--color-text)]">{item.product_name}</span>
                        </span>
                      ) : (
                        <>
                          <Num>{item.quantity}</Num>× {item.product_name}
                        </>
                      )}
                    </p>
                    {Array.isArray(item.addons) && item.addons.length > 0 && (
                      <p className="text-caption text-[var(--color-text-secondary)]">
                        {(item.addons as OrderItemOption[]).map((a) => a.name).join(' · ')}
                      </p>
                    )}
                    {item.notes && (
                      <p className="text-caption text-[var(--color-text-secondary)]">{item.notes}</p>
                    )}
                    {editing && (drafts[item.id] ?? item.quantity) === 0 && (
                      <p className="text-caption font-bold text-[var(--color-danger)]">سيُحذف هذا الصنف</p>
                    )}
                  </div>
                  <Money
                    amount={Number(item.unit_price) * (drafts[item.id] ?? item.quantity)}
                    currency={currency}
                    className="shrink-0 text-small text-[var(--color-text-secondary)]"
                  />
                </li>
              ))}
            </ul>
          ) : null}

          {/* Phase 4b — pick the lines that become a second check. Quantities are the
              only choice; the RPC refuses a paid order, a fired line and an empty
              remainder, so this panel does not re-state those rules. */}
          {splitting && (
            <div className="mt-3 rounded-[var(--radius-md)] border border-[var(--color-border)] p-3">
              <p className="mb-2 text-caption font-bold text-[var(--color-text-secondary)]">
                الكميات التي تنتقل إلى فاتورة جديدة
              </p>
              {(order.order_items ?? []).map((item) => {
                const q = splitQty[item.id] ?? 0;
                return (
                  <div key={item.id} className="flex items-center justify-between gap-2 py-1">
                    <span className="min-w-0 truncate text-small font-semibold">
                      {item.product_name}
                      <span className="ms-1 text-caption text-[var(--color-text-tertiary)]">
                        من {item.quantity}
                      </span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        aria-label={`إنقاص الكمية المنقولة من ${item.product_name}`}
                        onClick={() =>
                          setSplitQty((d) => ({ ...d, [item.id]: Math.max(0, (d[item.id] ?? 0) - 1) }))
                        }
                        className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--color-border-strong)]"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <Num className="min-w-[2ch] text-center">{q}</Num>
                      <button
                        type="button"
                        aria-label={`زيادة الكمية المنقولة من ${item.product_name}`}
                        onClick={() =>
                          setSplitQty((d) => ({
                            ...d,
                            [item.id]: Math.min(item.quantity, (d[item.id] ?? 0) + 1),
                          }))
                        }
                        className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--color-border-strong)]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {editable ? (
            <div className="mt-3 flex justify-end gap-2">
              {splitting ? (
                <>
                  <Button variant="secondary" size="sm" onClick={() => setSplitting(false)} disabled={saving}>
                    تراجع
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void split()}
                    disabled={saving || !Object.values(splitQty).some((q) => q > 0)}
                  >
                    {saving ? 'جارٍ التقسيم…' : 'تأكيد التقسيم'}
                  </Button>
                </>
              ) : editing ? (
                <>
                  <Button variant="secondary" size="sm" onClick={() => setEditing(false)} disabled={saving}>
                    تراجع
                  </Button>
                  <Button variant="primary" size="sm" onClick={() => void save()} disabled={saving}>
                    {saving ? 'جارٍ الحفظ…' : 'حفظ التعديلات'}
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="secondary" size="sm" onClick={enterEdit}>
                    تعديل الطلب
                  </Button>
                  {splittable && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setEditing(false);
                        setSplitQty({});
                        setSplitting(true);
                      }}
                    >
                      تقسيم الفاتورة
                    </Button>
                  )}
                </>
              )}
            </div>
          ) : null}

          {order.notes && (
            <div className="mt-3 rounded-[var(--radius-md)] bg-[var(--color-surface-sunken)] px-3 py-2">
              <p className="text-caption font-bold text-[var(--color-text-secondary)]">ملاحظات الطلب</p>
              <p className="text-small text-[var(--color-text)]">{order.notes}</p>
            </div>
          )}

          {/* Phase 1: the VAT invoice snapshot is issued when the sale is settled,
              so only a paid order has one to show. Opened in its own tab because
              the receipt page is the printable document, not a dashboard screen. */}
          {paid && (
            <div className="mt-3">
              <a
                href={`/receipt/${order.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm w-full"
              >
                <FileText className="h-4 w-4" aria-hidden="true" />
                عرض الفاتورة / الإيصال
              </a>
            </div>
          )}

          <p className="mt-4 text-caption text-[var(--color-text-secondary)]">
            الحالة تتغير من شاشة المطبخ، وتظهر هنا مباشرة.
          </p>
        </div>
      </div>
    </div>
  );
}
