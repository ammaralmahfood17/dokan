'use client';

// FIX-C-002: KitchenTicket — extracted from kitchen-client.tsx.
// One kitchen order card. Calm Surface v1.1: thin neutral border normally,
// 2px danger border + red timer + "متأخر" badge when overdue (the 3-layer
// overdue rule), timing badge (warn ≥5min), qty boxes, stage actions.
import { ORDER_STATUS_LABELS, ORDER_TYPE_LABELS, type OrderStatus, type OrderType } from '@/lib/types';
import { ORDER_STATUS_TONE, type StatusTone } from '@/lib/status-tone';
import { Ban, Check, Clock, Send } from 'lucide-react';
import { VOID_REASONS, type TicketWithItems } from './use-kitchen-rounds';
import { Num } from '@/components/ui/money';

/** The bar above each KDS ticket — the tone map, rendered as a solid strip. */
const TONE_BAR: Record<StatusTone, string> = {
  accent: 'bg-[var(--color-primary)]',
  warning: 'bg-[var(--color-warn)]',
  success: 'bg-[var(--color-success)]',
  danger: 'bg-[var(--color-danger)]',
  neutral: 'bg-[var(--color-border-strong)]',
};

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
    /** PROD-04: the guest said he transferred — staff confirm the money on handover. */
    payment_claimed_at?: string | null;
    paid_at?: string | null;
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
  highlighted = false,
  rounds,
  stationMode = false,
  onFire,
  onBump,
  onUnbump,
  onVoidItem,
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
  /** Phase 2: the kitchen's own rounds for this order (oldest first). */
  rounds?: TicketWithItems[];
  /**
   * Phase 2b: this board is one station's. The per-dish ticks are the station's own
   * work; the order-level «جاهز / تسليم» buttons move the WHOLE order and would let
   * the bar declare an order ready while the grill is still cooking, so they are not
   * offered here. The order's stage follows the rounds automatically.
   */
  stationMode?: boolean;
  onFire?: () => void;
  onBump?: (itemId: string) => void;
  onUnbump?: (itemId: string) => void;
  onVoidItem?: (itemId: string, reason: string) => void;
  /** Offline: a stage change cannot reach the server, so the action is refused
   *  instead of failing silently and leaving the board and the DB disagreeing. */
  disabled?: boolean;
  /** Arrived from a notification deep link (`/dashboard/kitchen?order=<id>`). */
  highlighted?: boolean;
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
  const labelNumber = String(order.tables ? order.tables.number : order.order_number);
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
      } ${highlighted ? 'ring-2 ring-[var(--color-primary)] ring-offset-2' : ''}`}
      data-order-id={order.id}
    >
      {/* A status colour bar so a cook reads the board by colour before reading any text.
          The colours come from ORDER_STATUS_TONE — the same map as the order badge and the
          table chip; KDS used to paint «قيد التحضير» the action colour (critique 2027-01-02,
          F10). */}
      <span
        aria-hidden="true"
        className={`-mx-3.5 -mt-3.5 mb-3 block h-1 ${TONE_BAR[ORDER_STATUS_TONE[status]]}`}
      />
      {/* Head — mockup: big order number + table label, ⏱ timer */}
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p
              className="font-display text-h1 font-bold leading-none tabular-nums text-[var(--color-text)]"
              dir="ltr"
            >
              #<Num>{String(order.order_number).padStart(3, '0')}</Num>
            </p>
            {/* The state as a word next to the number: a cook reads the column by
                colour, but colour alone is not a label (critique 2027-01-01). */}
            <span className="rounded-full bg-[var(--color-bg)] px-2 py-0.5 text-caption font-bold text-[var(--color-text-secondary)]">
              {ORDER_STATUS_LABELS[status]}
            </span>
          </div>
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
          <li key={l.key} className="text-h2 leading-8">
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
        {/* Phase 2 — the prep record. A dish added after the first fire arrives as
            round 2 below, not as a silent edit to round 1; a cancelled dish stays
            visible, struck through, with its reason. */}
        {rounds && rounds.length === 0 && order.status === 'pending' && onFire ? (
          <li className="pt-1">
            <button
              type="button"
              onClick={onFire}
              className="inline-flex min-h-12 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-label font-bold text-white"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              إرسال للمطبخ
            </button>
          </li>
        ) : null}
        {rounds && rounds.length > 0 ? (
          <li className="border-t border-dashed border-[var(--color-border)] pt-2">
            {rounds.map((t) => {
              const live = t.items.filter((i) => i.state !== 'void');
              const done = live.filter((i) => i.state === 'done').length;
              return (
                <div key={t.id} className="mb-1.5 last:mb-0">
                  <p className="mb-1 flex items-center gap-1.5 text-label font-bold text-[var(--color-text-secondary)]">
                    <span className="rounded-full bg-[var(--color-bg)] px-2 py-0.5 tabular-nums" dir="ltr">
                      {`#${t.round}`}
                    </span>
                    {t.round === 1 ? 'الدورة الأولى' : `دورة إضافية ${t.round}`}
                    <span className="font-normal text-[var(--color-text-tertiary)] tabular-nums" dir="ltr">
                      {`${done}/${live.length}`}
                    </span>
                    {t.status === 'served' ? (
                      <span className="font-normal text-[var(--color-success)]">· خرجت</span>
                    ) : null}
                    <a
                      href={`/ticket/${t.id}?print=1`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ms-auto inline-flex min-h-11 items-center rounded-[var(--radius-sm)] border border-[var(--color-border-strong)] px-3 text-caption font-bold"
                      aria-label={`طباعة تذكرة الدورة ${t.round}`}
                    >
                      طباعة
                    </a>
                  </p>
                  <ul className="list-none space-y-1 p-0">
                    {t.items.map((it) => {
                      const isDone = it.state === 'done';
                      const isVoid = it.state === 'void';
                      return (
                        <li key={it.id} className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isVoid || disabled}
                            onClick={() => (isDone ? onUnbump?.(it.id) : onBump?.(it.id))}
                            aria-label={
                              isVoid
                                ? `${it.name} ملغى`
                                : isDone
                                  ? `التراجع عن ${it.name}`
                                  : `تعليم ${it.name} جاهزاً`
                            }
                            title={isVoid ? undefined : isDone ? 'تراجع' : 'جاهز'}
                            className={`flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-sm)] border ${
                              isDone
                                ? 'border-[var(--color-success)] bg-[var(--color-success-tint)] text-[var(--color-success)]'
                                : 'border-[var(--color-border-strong)] text-[var(--color-text-tertiary)]'
                            }`}
                          >
                            {/* Both states carry the same glyph: a 44px square with an
                                invisible icon read as decoration, and in station mode this
                                is the only control that finishes a dish (F9). */}
                            <Check
                              className={`h-4 w-4 ${isDone ? '' : 'opacity-45'}`}
                              aria-hidden="true"
                            />
                          </button>
                          <span
                            className={`text-label font-semibold ${
                              isVoid
                                ? 'text-[var(--color-text-tertiary)] line-through'
                                : isDone
                                  ? 'text-[var(--color-text-secondary)] line-through'
                                  : 'text-[var(--color-text)]'
                            }`}
                          >
                            <span className="tabular-nums" dir="ltr">
                              {it.quantity}×
                            </span>{' '}
                            {it.name}
                          </span>
                          {isVoid ? (
                            <span className="truncate text-caption text-[var(--color-danger)]">
                              ملغى{it.void_reason ? ` — ${it.void_reason}` : ''}
                            </span>
                          ) : (
                            onVoidItem && !isDone && !disabled ? (
                              <details className="ms-auto shrink-0">
                                <summary className="flex min-h-11 cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] px-2 text-caption text-[var(--color-text-tertiary)]">
                                  <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                                  إلغاء
                                </summary>
                                <div className="flex flex-wrap gap-1 pt-1">
                                  {VOID_REASONS.map((r) => (
                                    <button
                                      key={r}
                                      type="button"
                                      onClick={() => onVoidItem(it.id, r)}
                                      className="rounded-[var(--radius-sm)] border border-[var(--color-border)] px-2 py-1 text-caption"
                                    >
                                      {r}
                                    </button>
                                  ))}
                                </div>
                              </details>
                            ) : null
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </li>
        ) : null}
        {order.notes && (
          <li className="mt-1.5 rounded-[var(--radius-md)] bg-[var(--color-bg)] px-2 py-1.5 text-label text-[var(--color-danger)]">
            {order.notes}
          </li>
        )}
      </ul>

      {/* Actions — one primary per stage, plus a cancel that requires a reason.
          A single-station board does not show them: its tools are the per-dish ticks. */}
      {!stationMode && (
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
      )}
    </article>
  );
}
