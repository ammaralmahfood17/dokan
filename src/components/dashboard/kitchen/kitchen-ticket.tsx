'use client';

// FIX-C-002: KitchenTicket — extracted from kitchen-client.tsx.
// One kitchen order card. Calm Surface v1.1: thin neutral border normally,
// 2px danger border + red timer + "متأخر" badge when overdue (the 3-layer
// overdue rule), timing badge (warn ≥5min), qty boxes, stage actions.
import { ORDER_TYPE_LABELS, type OrderStatus, type OrderType } from '@/lib/types';
import { Clock } from 'lucide-react';
import { Num } from '@/components/ui/money';

// FIX-C-002: أنواع محلية مستقلة (بنية التذكرة كما تصل من الـ parent)
export type KitchenTicketLine = {
  key: string;
  quantity: number;
  productName: string;
  addons: { name: string }[];
  notes: string | null;
};

export type KitchenTicketData = {
  order: {
    id: string;
    status: string;
    created_at: string;
    order_number: number;
    type: string;
    notes: string | null;
    guest_label?: string | null;
    tables?: { number: number } | null;
  };
  lines: KitchenTicketLine[];
  totalQty: number;
};

export const OVERDUE_MIN_PENDING = 15;
export const OVERDUE_MIN_PREPARING = 30;

export function KitchenTicket({
  ticket,
  now,
  onStart,
  onReady,
  onDeliver,
  onCancel,
  disabled = false,
}: {
  ticket: KitchenTicketData;
  /**
   * Wall clock from the board, or **null** on the server and on the first client
   * render — it is filled in a mount effect (see kitchen-client.tsx). Null means
   * "not known yet": no elapsed time and no overdue badge. Computing it here from
   * Date.now() instead would make the server HTML and the first client render
   * disagree, which is React error #418.
   */
  now: number | null;
  onStart: () => void;
  onReady: () => void;
  onDeliver: () => void;
  onCancel: () => void;
  /** Offline: a stage change cannot reach the server, so the action is refused
   *  instead of failing silently and leaving the board and the DB disagreeing. */
  disabled?: boolean;
}) {
  const { order, lines } = ticket;
  const status = order.status as OrderStatus;
  // Guard against a malformed/absent created_at — a NaN diff would silently
  // read "قبل NaN دقيقة" and never flag overdue.
  const createdMs = new Date(order.created_at).getTime();
  const timeKnown = now !== null && Number.isFinite(createdMs);
  const mins = timeKnown ? Math.max(0, Math.floor((now - createdMs) / 60000)) : 0;

  let overdue = false;
  if (status === 'pending' && mins >= OVERDUE_MIN_PENDING) overdue = true;
  if (status === 'preparing' && mins >= OVERDUE_MIN_PREPARING) overdue = true;

  // Localized service label: `طاولة 01` / `سفري 07` / `سيارة 12`.
  // The WORD must stay RTL while the IDENTIFIER must stay LTR — hence the two
  // spans in the render below (a single dir="ltr" paragraph used to reverse
  // the Arabic word's reading order).
  const typeLabel =
    ORDER_TYPE_LABELS[order.tables ? 'dinein' : (order.type as OrderType)] ?? order.type;
  const labelNumber = String(order.tables ? order.tables.number : order.order_number).padStart(
    2,
    '0'
  );
  // When the order was placed — the elapsed pill says «how late», this says
  // «since when», which is what a shift handover needs. Pinned to the shop's zone
  // so the server HTML and the browser render the same string (React #418).
  const placedAt = Number.isFinite(createdMs)
    ? new Date(createdMs).toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Bahrain',
      })
    : null;

  return (
    /* AR-4: اسم وصفي للتذكرة لقارئ الشاشة (رقم الطلب + التأخر) */
    <article
      aria-label={`طلب رقم ${order.order_number}${overdue ? ' - متأخر' : ''}`}
      className={`overflow-hidden rounded-[var(--radius-lg)] bg-[var(--color-surface)] p-3.5 ${
        overdue ? 'border-2 border-[var(--color-danger)]' : 'border border-[var(--color-border)]'
      }`}
    >
      {/* F8 (audit 2026-11-30): a status colour bar so a cook reads the board by colour — new is
          amber, in-progress blue, ready green — before reading any text. */}
      <span
        aria-hidden="true"
        className={`-mx-3.5 -mt-3.5 mb-3 block h-1 ${
          status === 'pending'
            ? 'bg-[var(--color-warn)]'
            : status === 'preparing'
              ? 'bg-[var(--color-primary)]'
              : status === 'ready'
                ? 'bg-[var(--color-success)]'
                : 'bg-[var(--color-border-strong)]'
        }`}
      />
      {/* Head — mockup: big order number + table label, ⏱ timer */}
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <p
            className="text-xl font-extrabold tabular-nums text-[var(--color-text)]"
            dir="ltr"
          >
            #<Num>{String(order.order_number).padStart(3, '0')}</Num>
          </p>
          <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-h3 font-semibold text-[var(--color-text-secondary)]">
            <span>
              {typeLabel}{' '}
              <span className="font-mono tabular-nums" dir="ltr">
                {labelNumber}
              </span>
            </span>
            {order.guest_label ? (
              <span className="font-bold text-[var(--color-text)]">{order.guest_label}</span>
            ) : null}
            {placedAt && (
              <span
                className="text-caption font-normal tabular-nums text-[var(--color-text-tertiary)]"
                title="وقت الطلب"
              >
                · {placedAt}
              </span>
            )}
          </p>
        </div>
        <p
          className={`rounded-full px-2 py-0.5 font-mono text-body font-extrabold tabular-nums ${
            overdue
              ? 'bg-[var(--color-danger-tint)] text-[var(--color-danger)]'
              : mins >= 10
                ? 'bg-[var(--color-danger-tint)] text-[var(--color-danger)]'
                : mins >= 5
                  ? 'bg-[var(--color-warn-tint)] text-[var(--color-warn)]'
                  : 'bg-[var(--color-bg)] text-[var(--color-text-secondary)]'
          }`}
          dir="ltr"
        >
          {/* The clock glyph keeps the width stable while the value is unknown, so
              the row does not jump when the real minutes land after mount. */}
          <Clock className="me-1 inline h-3.5 w-3.5" aria-hidden="true" />
          {timeKnown ? `${mins} د` : '—'}
        </p>
      </div>

      {/* Timing badge — the timer pill above already turns amber/red and carries the
          minutes, so this adds only the word «متأخر»; repeating the number here made
          every late ticket read «18 د» twice on one card. */}
      {overdue ? (
        <span className="mb-2.5 inline-flex items-center gap-1 rounded-full bg-[var(--color-danger-tint)] px-2.5 py-0.5 text-caption font-bold text-[var(--color-danger)]">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          متأخر
        </span>
      ) : null}

      {/* Items — mockup: qty box + name, addons/notes indented under */}
      <ul className="mb-3 list-none space-y-1.5 p-0">
        {lines.map((l) => (
          <li key={l.key} className="text-h3 leading-7">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-primary-tint)] text-caption font-extrabold text-[var(--color-text)]">
                <Num>{l.quantity}×</Num>
              </span>
              <span className="font-semibold">{l.productName}</span>
            </div>
            {l.addons.length > 0 && (
              <p className="ms-[30px] mt-0.5 text-label text-[var(--color-text-tertiary)]">
                {l.addons.map((a) => a.name).join(' · ')}
              </p>
            )}
            {l.notes && (
              <p className="ms-[30px] mt-0.5 text-label text-[var(--color-text-tertiary)]">
                ملاحظة: {l.notes}
              </p>
            )}
          </li>
        ))}
        {order.notes && (
          <li className="mt-1.5 rounded-[var(--radius-md)] bg-[var(--color-bg)] px-2 py-1.5 text-label text-[var(--color-danger)]">
            {order.notes}
          </li>
        )}
      </ul>

      {/* Actions — one primary per stage, plus a cancel that requires a reason. */}
      <div className="flex gap-2">
        {status === 'pending' && (
          <button
            type="button"
            onClick={onStart}
            disabled={disabled}
            title={disabled ? 'غير متصل — لا يمكن تحديث الحالة' : undefined}
            className="min-h-[56px] flex-1 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-4 text-body font-bold text-white transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            بدء التحضير
          </button>
        )}
        {status === 'preparing' && (
          <button
            type="button"
            onClick={onReady}
            disabled={disabled}
            title={disabled ? 'غير متصل — لا يمكن تحديث الحالة' : undefined}
            className="min-h-[56px] flex-1 rounded-[var(--radius-md)] bg-[var(--color-success-tint)] px-4 text-body font-bold text-[var(--color-success)] transition-colors hover:bg-[var(--color-success)] hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
          >
            جاهز للتسليم
          </button>
        )}
        {status === 'ready' && (
          <button
            type="button"
            onClick={onDeliver}
            disabled={disabled}
            title={disabled ? 'غير متصل — لا يمكن تحديث الحالة' : undefined}
            className="min-h-[56px] flex-1 rounded-[var(--radius-md)] bg-[var(--color-bg)] px-4 text-body font-bold text-[var(--color-text-tertiary)] transition-colors hover:bg-[var(--color-border)] hover:text-[var(--color-text)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            تم التسليم
          </button>
        )}
        {status !== 'delivered' && status !== 'cancelled' && (
          <button
            type="button"
            onClick={onCancel}
            disabled={disabled}
            className="flex min-h-[56px] shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-danger)]/30 px-3 text-caption font-bold text-[var(--color-danger)] transition-colors hover:bg-[var(--color-danger-tint)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            إلغاء
          </button>
        )}
      </div>
    </article>
  );
}
