'use client';

// FIX-C-003: Order-success screen — extracted from menu-client.tsx.
// UX-U1: شريط حالة الطلب الحي — polling خفيف (12s) على /api/public/order-status
// يعرض تقدم الطلب (قيد الانتظار → قيد التحضير → جاهز) مع اهتزاز عند الجاهزية.
import { Bell, Check, Copy, FileText, Clock } from 'lucide-react';
import Link from 'next/link';
import { formatMoney } from '@/lib/utils';
import { aheadLine, remainingMinutes } from '@/lib/wait-estimate';
import { Button } from '@/components/ui/button';
import { useEffect, useRef, useState } from 'react';
import {
  isIosDevice,
  isStandalone,
  pushSupported,
  subscribeGuestPush,
} from '@/lib/guest-push-client';

type OrderStatus = 'pending' | 'preparing' | 'ready' | 'delivered' | 'cancelled';

const STEPS: { key: OrderStatus; label: string }[] = [
  { key: 'pending', label: 'قيد الانتظار' },
  { key: 'preparing', label: 'قيد التحضير' },
  { key: 'ready', label: 'جاهز' },
];

function stepIndex(status: OrderStatus): number {
  switch (status) {
    case 'pending': return 0;
    case 'preparing': return 1;
    case 'ready':
    case 'delivered': return 2;
    default: return -1; // cancelled
  }
}

export function OrderSuccessState({
  orderNumber,
  orderId,
  projectSlug,
  totalAmount,
  currency,
  guestLabel,
  guestTotal,
  busyAction,
  onCallService,
  showService = true,
  onOrderMore,
  canReorder,
  onReorder,
}: {
  orderNumber: number;
  orderId?: string;
  projectSlug?: string;
  totalAmount: number;
  currency: string;
  /** Optional guest name entered at checkout — shown back for confirmation. */
  guestLabel?: string | null;
  /** Running total of THIS guest's orders at the shared table (null when unattributed). */
  guestTotal?: number | null;
  busyAction: 'waiter' | 'bill' | null;
  onCallService: (kind: 'waiter' | 'bill') => void;
  /** false on pickup: there is no table to call a waiter to. */
  showService?: boolean;
  onOrderMore: () => void;
  /** UX-6: «كرر الطلب» — restore the same lines into the cart. */
  canReorder?: boolean;
  onReorder?: () => void;
}) {
  const [status, setStatus] = useState<OrderStatus | null>(null);
  const [cancelReason, setCancelReason] = useState<string | null>(null);
  const [lost, setLost] = useState(false);
  // «عادةً يجهز خلال ~X دقيقة» — today's average prep time from the status API.
  const [avgMinutes, setAvgMinutes] = useState<number | null>(null);
  // Queue-aware wait: `etaMinutes` is measured from the moment the order was placed,
  // so what the customer reads is what is LEFT after subtracting the elapsed time.
  const [etaMinutes, setEtaMinutes] = useState<number | null>(null);
  const [ahead, setAhead] = useState<number | null>(null);
  const [elapsedMinutes, setElapsedMinutes] = useState(0);
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<{ name: string; quantity: number }[]>([]);
  const [copied, setCopied] = useState(false);
  const notifiedRef = useRef(false);
  /** Opt-in state for «نناديك» — 'unknown' until the browser is inspected on mount. */
  const [pushState, setPushState] = useState<
    'unknown' | 'offer' | 'install' | 'denied' | 'done' | 'busy'
  >('unknown');

  // The menu promises «بترن لما يجهز», which is only true once the customer
  // allows notifications. Ask HERE, on the screen they are still looking at,
  // instead of relying on them opening the status page: production showed 117
  // READY orders with zero customer subscriptions.
  useEffect(() => {
    if (!orderId) return;
    const raf = requestAnimationFrame(() => {
      if (!pushSupported()) {
        setPushState('install');
        return;
      }
      if (isIosDevice() && !isStandalone()) {
        setPushState('install');
        return;
      }
      if (Notification.permission === 'granted') {
        // Already allowed: subscribe this order quietly.
        void subscribeGuestPush(orderId).then((o) => setPushState(o === 'done' ? 'done' : 'offer'));
        return;
      }
      if (Notification.permission === 'default') { setPushState('offer'); return; }
      // 'denied' used to leave the state at 'unknown' — the page then said «بتقدر
      // تسكّر المنيو» while the promise to call him was already impossible. Say it.
      if (Notification.permission === 'denied') setPushState('denied');
    });
    return () => cancelAnimationFrame(raf);
  }, [orderId]);

  async function enablePush() {
    if (!orderId) return;
    setPushState('busy');
    const outcome = await subscribeGuestPush(orderId);
    setPushState(outcome === 'done' ? 'done' : 'offer');
  }

  // UX-6: نسخ رقم الطلب — للرجوع له عند سؤال الموظف
  async function copyOrderNumber() {
    try {
      await navigator.clipboard.writeText(String(orderNumber));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard محجوب (سياق غير آمن) — الرقم ظاهر للنسخ اليدوي أصلاً
    }
  }

  // UX-U1: شريط حالة الطلب الحي.
  // A staff status change must reach the customer FAST — the old flat 12s poll
  // left them reading «قيد الانتظار» for up to twelve seconds after the kitchen
  // had already started the order (owner report 2026-10-06). The cadence is now
  // adaptive: 3s while the wait is short (the window where the customer is
  // actually watching the screen), backing off to 10s once the order has been
  // sitting a while, plus an immediate re-check whenever the tab returns to the
  // foreground — a customer who switched away comes back to a fresh status
  // instead of waiting out the next tick.
  useEffect(() => {
    if (!orderId || !projectSlug) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;

    /** Fast window: ~2 minutes at 2.5s, then a slower watch for ~10 more minutes. */
    const FAST_MS = 2500;
    const SLOW_MS = 10000;
    const FAST_ATTEMPTS = 48;
    const MAX_ATTEMPTS = 108;

    const schedule = () => {
      if (stopped) return;
      if (attempts >= MAX_ATTEMPTS) {
        stopped = true;
        return;
      }
      timer = setTimeout(check, attempts < FAST_ATTEMPTS ? FAST_MS : SLOW_MS);
    };

    const check = async () => {
      try {
        const res = await fetch(
          `/api/public/order-status?orderId=${encodeURIComponent(orderId)}&projectSlug=${encodeURIComponent(projectSlug)}`
        );
        if (stopped) return;
        if (!res.ok) {
          setLost(true);
          attempts += 1;
          schedule();
          return;
        }
        const data = (await res.json()) as {
          status: OrderStatus;
          cancelReason?: string | null;
          avgMinutes?: number | null;
          etaMinutes?: number | null;
          ahead?: number | null;
          elapsedMinutes?: number;
          busy?: boolean;
          items?: { name: string; quantity: number }[];
        };
        if (stopped) return;
        setStatus(data.status);
        setCancelReason(data.cancelReason ?? null);
        setAvgMinutes(typeof data.avgMinutes === 'number' ? data.avgMinutes : null);
        setEtaMinutes(typeof data.etaMinutes === 'number' ? data.etaMinutes : null);
        setAhead(typeof data.ahead === 'number' ? data.ahead : null);
        setElapsedMinutes(typeof data.elapsedMinutes === 'number' ? data.elapsedMinutes : 0);
        setBusy(data.busy === true);
        setItems(Array.isArray(data.items) ? data.items : []);
        setLost(false);

        const idx = stepIndex(data.status);
        if (idx >= 2) {
          // جاهز/تم التسليم — تنبيه المستخدم مرة واحدة فقط
          if (!notifiedRef.current) {
            notifiedRef.current = true;
            if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
              try { navigator.vibrate([200, 100, 200]); } catch { /* ignore */ }
            }
          }
          stopped = true;
          return;
        }
        attempts += 1;
        schedule();
      } catch {
        // شبكة عابرة — المحاولة التالية تلتقطها
        attempts += 1;
        schedule();
      }
    };

    // Coming back to the tab must not mean waiting up to 10s for the next tick.
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !stopped) {
        if (timer) clearTimeout(timer);
        void check();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    void check();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [orderId, projectSlug]);

  const idx = status ? stepIndex(status) : 0;
  const cancelled = status === 'cancelled';
  const remaining =
    etaMinutes !== null ? remainingMinutes(etaMinutes, elapsedMinutes) : null;

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[var(--color-bg)] px-6 text-center page-enter">
      <div
        className={`mb-5 flex h-16 w-16 items-center justify-center rounded-full text-white ${cancelled ? 'bg-[var(--color-danger)]' : ''}`}
        style={cancelled ? undefined : { background: 'var(--color-primary)' }}
      >
        {cancelled ? <Bell className="h-8 w-8" /> : <Check className="h-8 w-8" />}
      </div>
      <h1 className="text-xl font-bold">{cancelled ? 'تم إلغاء الطلب' : 'تم استلام طلبك'}</h1>
      {cancelled && cancelReason ? (
        <p className="mx-auto mt-3 max-w-sm rounded-[var(--radius-md)] bg-[var(--color-danger-tint)] px-4 py-2.5 text-sm font-semibold text-[var(--color-danger)]">
          السبب: {cancelReason}
        </p>
      ) : null}
      <p className="ticket-edge mt-4 flex w-full max-w-sm items-center justify-center gap-3 rounded-[var(--radius-lg)] bg-[var(--color-surface)] px-4 py-3 text-sm text-[var(--color-text-secondary)]">
        رقم الطلب{' '}
        <span dir="ltr" className="text-display font-bold tabular-nums text-[var(--color-text)]">
          {orderNumber}
        </span>{' '}
        <button
          type="button"
          onClick={copyOrderNumber}
          aria-label="نسخ رقم الطلب"
          className="inline-flex h-12 w-12 items-center justify-center rounded-full text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-sunken)]"
        >
          {copied ? <Check className="h-4 w-4 text-[var(--color-primary)]" /> : <Copy className="h-4 w-4" />}
        </button>
      </p>
      <p className="mt-2 text-lg font-bold">{formatMoney(totalAmount, currency)}</p>

      {/* The pager — the page this state cannot be: close the tab and the order
          still has somewhere to live, and the push notification has a target. */}
      {orderId && projectSlug && !cancelled ? (
        <div className="mt-6 w-full max-w-xs">
          {/* «نناديك» leads when the browser can offer it: production showed
              thousands of orders and ZERO customer subscriptions while the ask
              sat as a quiet secondary button. The pager link stays one tap away
              as the secondary action. */}
          {pushState === 'offer' ? (
            <>
              <button
                type="button"
                onClick={() => void enablePush()}
                className="btn btn-primary w-full justify-center gap-2"
              >
                <Bell className="h-4 w-4" />
                نناديك لما يجهز
              </button>
              <Link
                href={`/${projectSlug}/order/${orderId}`}
                className="btn btn-secondary mt-2 w-full"
              >
                افتح صفحة الطلب
              </Link>
            </>
          ) : (
            <Link href={`/${projectSlug}/order/${orderId}`} className="btn btn-primary w-full">
              افتح صفحة الطلب
            </Link>
          )}
          {pushState === 'busy' ? (
            <p className="mt-3 text-center text-small font-bold text-[var(--color-text-muted)]">
              جاري التفعيل…
            </p>
          ) : null}
          {pushState === 'done' ? (
            <p className="mt-3 flex items-center justify-center gap-1.5 text-small font-bold text-[var(--color-primary)]">
              <Check className="h-4 w-4" />
              بنناديك لما يجهز
            </p>
          ) : null}
          {pushState === 'install' ? (
            <p className="mt-3 text-center text-caption text-[var(--color-text-muted)]">
              على الآيفون: شارك ← «إضافة إلى الشاشة الرئيسية»، وبعدها يناديك المتصفح لما يجهز.
            </p>
          ) : null}
          {pushState === 'denied' ? (
            <p className="mt-3 text-center text-caption text-[var(--color-text-muted)]">
              الإشعارات مقفلة لهذا الموقع من إعدادات المتصفح — أبقِ هذه الصفحة مفتوحة وبنرن لك
              هنا، أو افتحها من جديد عند الجاهزية.
            </p>
          ) : null}
          {pushState === 'unknown' ? (
            <p className="mt-2 text-center text-xs text-[var(--color-text-muted)]">
              بتقدر تسكّر المنيو — صفحة الطلب بتحفظ لك مكانك.
            </p>
          ) : null}
        </div>
      ) : null}

      {/* «شنو طلبت وكم حسابه؟» — the lines the kitchen is working on, printed back to
          the customer on the screen he already has open, so nobody has to ask the
          counter what the order was. */}
      {items.length > 0 ? (
        <div className="mt-3 w-full max-w-sm rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3 text-start">
          <p className="text-caption font-semibold text-[var(--color-text-secondary)]">طلبك</p>
          <ul className="mt-1 divide-y divide-[var(--color-border)]">
            {items.map((item, index) => (
              <li
                key={`${item.name}-${index}`}
                className="flex items-center justify-between gap-3 py-1.5 text-sm"
              >
                <span className="min-w-0 flex-1">{item.name}</span>
                <span className="flex-none text-caption font-semibold text-[var(--color-text-secondary)]">
                  × <span dir="ltr" className="tabular-nums">{item.quantity}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Guest identity — the running bill for THIS customer on the shared table,
          so five people at one table each see their own total, not the table's. */}
      {guestLabel || (guestTotal != null && guestTotal > 0) ? (
        <div className="mt-3 w-full max-w-sm rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
          {guestLabel ? (
            <p className="text-small font-bold text-[var(--color-text)]">باسم {guestLabel}</p>
          ) : null}
          {guestTotal != null && guestTotal > 0 ? (
            <p className="mt-0.5 text-small text-[var(--color-text-secondary)]">
              إجمالي حسابك على هذه الطاولة:{' '}
              <span className="font-bold text-[var(--color-text)]">
                {formatMoney(guestTotal, currency)}
              </span>
            </p>
          ) : null}
        </div>
      ) : null}

      {/* UX-U1: شريط حالة الطلب الحي */}
      {orderId && projectSlug && !cancelled && (
        <div className="mt-6 w-full max-w-sm rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
          <div className="flex items-center justify-center gap-1">
            {STEPS.map((s, i) => {
              const active = i === idx;
              const done = i < idx;
              return (
                <div key={s.key} className="flex flex-1 flex-col items-center gap-1.5">
                  <div
                    className={`flex h-7 w-7 items-center justify-center rounded-full border-2 text-caption font-bold transition-colors ${
                      done
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white'
                        : active
                          ? 'border-[var(--color-primary)] bg-[var(--color-primary-tint)] text-[var(--color-primary)]'
                          : 'border-[var(--color-border)] text-[var(--color-text-muted)]'
                    }`}
                  >
                    {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                  </div>
                  <span className={`text-caption font-semibold ${active ? 'text-[var(--color-text)]' : 'text-[var(--color-text-muted)]'}`}>
                    {s.label}
                  </span>
                </div>
              );
            })}
          </div>
          {(remaining !== null || avgMinutes !== null) &&
          (status === 'pending' || status === 'preparing') ? (
            <p className="mt-3 text-caption font-semibold text-[var(--color-text-secondary)]">
              {remaining !== null ? (
                <>
                  متبقي ~<span dir="ltr">{remaining}</span> دقيقة
                </>
              ) : (
                <>
                  عادةً يجهز خلال ~<span dir="ltr">{avgMinutes}</span> دقيقة
                </>
              )}
            </p>
          ) : null}
          {ahead !== null && (status === 'pending' || status === 'preparing') && aheadLine(ahead) ? (
            <p className="mt-2 text-caption font-semibold text-[var(--color-text-secondary)]">
              {aheadLine(ahead)}
            </p>
          ) : null}
          {busy && (status === 'pending' || status === 'preparing') ? (
            <p className="mx-auto mt-2 max-w-sm rounded-[var(--radius-md)] bg-[var(--color-primary-tint)] px-3 py-2 text-caption font-semibold text-[var(--color-primary)]">
              شكراً على انتظارك — الضغط عالٍ علينا الآن، ونشتغل على طلبك بسرعة.
            </p>
          ) : null}
          <div className="mt-3 flex items-center justify-center gap-1.5 text-caption text-[var(--color-text-secondary)]">
            <Clock className="h-3.5 w-3.5" />
            {lost
              ? 'ما قدرنا نحدّث الحالة — افتح صفحة الطلب من جديد'
              : status === 'ready' || status === 'delivered'
                ? 'طلبك جاهز'
                : status === 'preparing'
                  ? 'طلبك قيد التحضير — يتم تحديث الحالة تلقائيًا'
                  : 'طلبك قيد الانتظار — يتم تحديث الحالة تلقائيًا'}
          </div>
        </div>
      )}

      {showService && (
        <p className="mt-4 text-xs text-[var(--color-text-muted)]">
          يمكنك طلب الموظف أو الفاتورة من الأزرار أدناه
        </p>
      )}

      {showService && (
      <div className="mt-6 flex w-full max-w-xs flex-col gap-3">
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => onCallService('waiter')}
          className="min-h-[48px] flex w-full items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 text-sm font-bold transition-colors hover:bg-[var(--color-bg)] disabled:opacity-50"
        >
          <Bell className="h-4 w-4" />
          {busyAction === 'waiter' ? 'جاري…' : 'طلب موظف'}
        </button>
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => onCallService('bill')}
          className="min-h-[48px] flex w-full items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 text-sm font-bold transition-colors hover:bg-[var(--color-bg)] disabled:opacity-50"
        >
          <FileText className="h-4 w-4" />
          {busyAction === 'bill' ? 'جاري…' : 'طلب الفاتورة'}
        </button>
      </div>

      )}

      <div className="mt-6 flex w-full max-w-xs flex-col gap-3">
        <Button variant="secondary" onClick={onOrderMore}>
          طلب المزيد
        </Button>
        {canReorder && onReorder && (
          <Button variant="ghost" onClick={onReorder}>
            كرر الطلب (نفس الأصناف)
          </Button>
        )}
      </div>
    </div>
  );
}
