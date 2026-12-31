'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell, Check, Clock, Volume2 } from 'lucide-react';
import type { OrderStatus } from '@/lib/types';
import {
  nextPollPlan,
  pagerPhase,
  pagerStepIndex,
  permissionPlan,
  ringPattern,
  shouldAlert,
  type PagerPhase,
} from '@/lib/order-pager';
import { isIosDevice, isStandalone, subscribeGuestPush } from '@/lib/guest-push-client';
import { formatMoney } from '@/lib/utils';
import { aheadLine, remainingMinutes } from '@/lib/wait-estimate';
import { formatIban } from '@/lib/benefitpay';

/**
 * شاشة «المنادي» — the page the customer keeps open (or returns to) while his
 * order is being made. Every rule lives in src/lib/order-pager.ts and is unit
 * tested there; this file is wiring: poll, ring, wake lock, push opt-in.
 *
 * It is deliberately usable with NO JavaScript features beyond fetch: if push,
 * wake lock or vibration are unavailable the page still shows the live state and
 * still rings on the transition it observes.
 */

const STEPS = ['قيد الانتظار', 'قيد التحضير', 'جاهز'] as const;
const PROMPT_KEY = 'dokan-pager-prompt';
const SOUND_KEY = 'dokan-pager-sound';

type Banner = 'hidden' | 'ask' | 'install' | 'done';

type StatusPayload = {
  status: OrderStatus;
  orderNumber?: number;
  cancelReason?: string | null;
  avgMinutes?: number | null;
  etaMinutes?: number | null;
  /** Orders still in the kitchen before this one (pending + preparing). */
  ahead?: number | null;
  elapsedMinutes?: number;
  busy?: boolean;
  items?: { name: string; quantity: number }[];
  total?: number;
  /** PROD-02b: a car-pickup order (walkin, no service_type). */
  pickup?: boolean;
  arrived?: boolean;
  /** PROD-04 — the guest's «أرسلت التحويل» claim, the stated preference, payment state, IBAN. */
  paymentClaimed?: boolean;
  paymentPreference?: string | null;
  paid?: boolean;
  iban?: string | null;
};

/** The one line the customer reads at a glance. */
const PHASE_LABEL: Record<PagerPhase, string> = {
  waiting: 'طلبك قيد الانتظار',
  preparing: 'طلبك قيد التحضير',
  ready: 'طلبك جاهز',
  done: 'تم استلام طلبك',
  cancelled: 'تم إلغاء الطلب',
};

export function OrderStatusClient({
  projectSlug,
  orderId,
  storeName,
  currency,
}: {
  projectSlug: string;
  orderId: string | null;
  storeName: string;
  currency: string;
}) {
  const [status, setStatus] = useState<OrderStatus | null>(null);
  const [orderNumber, setOrderNumber] = useState<number | null>(null);
  const [cancelReason, setCancelReason] = useState<string | null>(null);
  const [lost, setLost] = useState(false);
  const [missing, setMissing] = useState(false);
  const [soundReady, setSoundReady] = useState(false);
  const [banner, setBanner] = useState<Banner>('hidden');
  const [pushBusy, setPushBusy] = useState(false);
  const [avgMinutes, setAvgMinutes] = useState<number | null>(null);
  const [etaMinutes, setEtaMinutes] = useState<number | null>(null);
  const [ahead, setAhead] = useState<number | null>(null);
  const [elapsedMinutes, setElapsedMinutes] = useState(0);
  const [busy, setBusy] = useState(false);
  // PROD-04 — «أرسلت التحويل» on a car-pickup order (IBAN shown, claim recorded).
  const [iban, setIban] = useState<string | null>(null);
  const [paid, setPaid] = useState(false);
  const [claimed, setClaimed] = useState(false);
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [ibanCopied, setIbanCopied] = useState(false);
  // PROD-02b — car pickup: the «وصلت» button state.
  const [pickup, setPickup] = useState(false);
  const [arrived, setArrived] = useState(false);
  const [arriving, setArriving] = useState(false);
  const [arriveError, setArriveError] = useState<string | null>(null);
  const [items, setItems] = useState<{ name: string; quantity: number }[]>([]);
  const [total, setTotal] = useState<number | null>(null);

  const alertedRef = useRef(false);
  const prevPhaseRef = useRef<PagerPhase | null>(null);

  const phase = status ? pagerPhase(status) : null;

  /* ------------------------------------------------------------------ poll */

  useEffect(() => {
    if (!orderId) return;

    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let failures = 0;
    const startedAt = Date.now();

    const schedule = () => {
      if (stopped) return;
      const plan = nextPollPlan(attempt, Date.now() - startedAt, failures);
      timer = setTimeout(check, plan.delayMs);
    };

    const check = async () => {
      try {
        const res = await fetch(
          `/api/public/order-status?orderId=${encodeURIComponent(orderId)}&projectSlug=${encodeURIComponent(projectSlug)}`,
          { cache: 'no-store' }
        );
        if (stopped) return;
        if (res.status === 404) {
          // The order does not exist (or was deleted): retrying forever would be
          // a lie about a queue position that is not there.
          stopped = true;
          setMissing(true);
          return;
        }
        if (!res.ok) {
          failures += 1;
          attempt += 1;
          setLost(true);
          schedule();
          return;
        }
        const data = (await res.json()) as StatusPayload;
        if (stopped) return;
        failures = 0;
        setLost(false);
        setStatus(data.status);
        setOrderNumber(typeof data.orderNumber === 'number' ? data.orderNumber : null);
        setCancelReason(data.cancelReason ?? null);
        setAvgMinutes(typeof data.avgMinutes === 'number' ? data.avgMinutes : null);
        setEtaMinutes(typeof data.etaMinutes === 'number' ? data.etaMinutes : null);
        setAhead(typeof data.ahead === 'number' ? data.ahead : null);
        setElapsedMinutes(typeof data.elapsedMinutes === 'number' ? data.elapsedMinutes : 0);
        setBusy(data.busy === true);
        setPickup(data.pickup === true);
        setArrived(data.arrived === true);
        setIban(typeof data.iban === 'string' && data.iban.length > 0 ? data.iban : null);
        setPaid(data.paid === true);
        setClaimed(data.paymentClaimed === true);
        setItems(Array.isArray(data.items) ? data.items : []);
        setTotal(typeof data.total === 'number' ? data.total : null);

        const next = pagerPhase(data.status);
        if (next === 'ready' || next === 'done' || next === 'cancelled') {
          stopped = true;
          return;
        }
        attempt += 1;
        schedule();
      } catch {
        if (stopped) return;
        failures += 1;
        attempt += 1;
        setLost(true);
        schedule();
      }
    };

    // Coming back to the tab must not wait for the next tick.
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

  /* --------------------------------------------------------------- ringing */

  const playRing = useCallback(async () => {
    for (let i = 0; i < 3; i += 1) {
      try {
        const audio = new Audio('/sounds/notification.wav');
        await audio.play();
      } catch {
        // Autoplay blocked: the visual state change is still correct, and the
        // customer can unlock sound with the button below.
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1_400));
    }
  }, []);

  useEffect(() => {
    if (!phase) return;
    if (shouldAlert(prevPhaseRef.current, phase, alertedRef.current)) {
      alertedRef.current = true;
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(ringPattern());
        } catch {
          // Vibration is a courtesy, never a requirement.
        }
      }
      void playRing();
    }
    prevPhaseRef.current = phase;
  }, [phase, playRing]);

  const unlockSound = useCallback(async () => {
    try {
      const audio = new Audio('/sounds/notification.wav');
      audio.volume = 0;
      await audio.play();
      audio.pause();
      setSoundReady(true);
      try {
        localStorage.setItem(SOUND_KEY, '1');
      } catch {
        // private mode — the sound works for this visit only
      }
    } catch {
      setSoundReady(false);
    }
  }, []);

  useEffect(() => {
    // Deferred one frame, like the menu's cart restore: SSR and the first client
    // render agree, then the stored preference is applied.
    const raf = requestAnimationFrame(() => {
      try {
        if (localStorage.getItem(SOUND_KEY) === '1') setSoundReady(true);
      } catch {
        // storage blocked: the button stays, which is the graceful path
      }
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  /* -------------------------------------------------------------- wake lock */

  useEffect(() => {
    type WakeLockLike = { release: () => Promise<void> };
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockLike> };
    };
    if (!nav.wakeLock) return;

    let sentinel: WakeLockLike | null = null;
    let stopped = false;

    const acquire = async () => {
      if (stopped) return;
      try {
        sentinel = await nav.wakeLock!.request('screen');
      } catch {
        // Denied or unsupported (battery saver, iOS): the screen may sleep,
        // which is exactly why the push opt-in exists.
      }
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') void acquire();
    };

    void acquire();
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      void sentinel?.release().catch(() => {});
    };
  }, []);

  /* ------------------------------------------------------------- push opt-in */

  useEffect(() => {
    if (!orderId) return;
    // One frame later, so the banner never appears during hydration and the
    // first client render matches the server's.
    const raf = requestAnimationFrame(() => {
      try {
        if (localStorage.getItem(PROMPT_KEY)) return;
      } catch {
        // storage blocked: show the banner rather than hide a feature
      }
      const supported =
        'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
      const plan = permissionPlan({ isIos: isIosDevice(), installed: isStandalone(), supported });
      if (plan.action === 'unsupported') return;
      if (plan.action === 'install') {
        setBanner('install');
        return;
      }
      if (Notification.permission === 'default') setBanner('ask');
    });
    return () => cancelAnimationFrame(raf);
  }, [orderId]);

  const enablePush = useCallback(async () => {
    if (!orderId) return;
    setPushBusy(true);
    try {
      const outcome = await subscribeGuestPush(orderId);
      if (outcome === 'denied') {
        setBanner('hidden');
        try {
          localStorage.setItem(PROMPT_KEY, 'denied');
        } catch {
          // ignore
        }
        return;
      }
      setBanner(outcome === 'done' ? 'done' : 'hidden');
      try {
        localStorage.setItem(PROMPT_KEY, '1');
      } catch {
        // ignore
      }
    } finally {
      setPushBusy(false);
    }
  }, [orderId]);

  /** PROD-02b: «وصلت» — tells the shop the car is parked. Idempotent on the server. */
  async function markArrived() {
    if (!orderId || arriving || arrived) return;
    setArriving(true);
    setArriveError(null);
    try {
      const res = await fetch('/api/public/arrived', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectSlug, orderId }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        setArriveError(data?.error ?? 'تعذّر إرسال «وصلت» — جرّب مرة ثانية');
        return;
      }
      setArrived(true);
    } catch {
      setArriveError('تعذّر الاتصال — جرّب مرة ثانية');
    } finally {
      setArriving(false);
    }
  }

  /** PROD-04: «أرسلت التحويل» — records the claim only; the staff verify the money. */
  async function claimTransfer() {
    if (!orderId || claimBusy || claimed) return;
    setClaimBusy(true);
    setClaimError(null);
    try {
      const res = await fetch('/api/public/payment-claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectSlug, orderId }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        setClaimError(data?.error ?? 'ما قدرنا نرسل الإشعار — قل للموظف');
        return;
      }
      setClaimed(true);
    } catch {
      setClaimError('تعذّر الاتصال — جرّب مرة ثانية');
    } finally {
      setClaimBusy(false);
    }
  }

  async function copyIban() {
    if (!iban) return;
    try {
      await navigator.clipboard.writeText(iban);
      setIbanCopied(true);
    } catch {
      /* the IBAN is on screen and selectable — a failed copy is not an error */
    }
  }

  const dismissBanner = useCallback(() => {
    setBanner('hidden');
    try {
      localStorage.setItem(PROMPT_KEY, 'dismissed');
    } catch {
      // ignore
    }
  }, []);

  /* ------------------------------------------------------------------ render */

  if (!orderId || missing) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">
        <h1 className="text-lg font-bold">الطلب غير موجود</h1>
        <p className="text-sm text-[var(--color-text-secondary)]">
          تأكد من الرابط، أو اسأل موظف المطعم عن رقم طلبك.
        </p>
        <Link className="btn btn-primary" href={`/${projectSlug}`}>
          الرجوع للمتجر
        </Link>
      </main>
    );
  }

  const stepIndex = phase ? pagerStepIndex(phase) : 0;
  const cancelled = phase === 'cancelled';
  const ready = phase === 'ready' || phase === 'done';
  const waiting = !ready && !cancelled;
  const remaining =
    etaMinutes !== null ? remainingMinutes(etaMinutes, elapsedMinutes) : null;
  const activeLabel = phase ? PHASE_LABEL[phase] : 'جارٍ التحقق من حالة طلبك';

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-5 px-5 py-10">
      <header className="text-center">
        <p className="text-caption font-semibold text-[var(--color-text-secondary)]">{storeName}</p>
        <h1 className="mt-2 text-h3 font-semibold">
          {orderNumber !== null ? (
            <>
              طلب رقم <span className="block font-display text-display font-bold tabular-nums">{orderNumber}</span>
            </>
          ) : (
            'طلبك'
          )}
        </h1>
      </header>

      <div
        className={`ticket-edge rounded-[var(--radius-lg)] border bg-[var(--color-surface)] p-5 text-center ${
          ready
            ? 'border-[var(--color-primary)]'
            : 'border-[var(--color-border)]'
        }`}
      >
        <div
          aria-hidden="true"
          className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full ${
            cancelled
              ? 'bg-[var(--color-danger-tint)] text-[var(--color-danger)]'
              : ready
                ? 'bg-[var(--color-primary)] text-white'
                : 'bg-[var(--color-primary-tint)] text-[var(--color-primary)]'
          } ${ready ? 'animate-pulse' : ''}`}
        >
          {cancelled ? (
            <Bell className="h-7 w-7" />
          ) : ready ? (
            <Bell className="h-7 w-7" />
          ) : (
            <Clock className="h-7 w-7" />
          )}
        </div>

        {/* aria-live: the ring alone is not an announcement for a deaf customer. */}
        <p role="status" aria-live="polite" className="mt-4 text-lg font-bold">
          {activeLabel}
        </p>

        {lost ? (
          <p className="mt-1 text-caption text-[var(--color-text-muted)]">
            ما قدرنا نحدّث الحالة — نحاول مرة ثانية تلقائيًا
          </p>
        ) : null}

        {!lost && waiting && (remaining !== null || avgMinutes !== null) ? (
          <p className="mt-1 text-caption font-semibold text-[var(--color-text-secondary)]">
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

        {/* «قبلك N طلب» — the same `ahead` the ETA is computed from: orders still
            pending/preparing before this one. 0 reads «دورك الحين». */}
        {!lost && waiting && ahead !== null && aheadLine(ahead) ? (
          <p className="mt-1 text-caption font-semibold text-[var(--color-text-secondary)]">
            {aheadLine(ahead)}
          </p>
        ) : null}

        {/* Load is not an excuse, but it IS an explanation: when the queue is real the
            screen says thank you instead of pretending it is a normal afternoon. */}
        {waiting && busy ? (
          <p className="mx-auto mt-3 max-w-sm rounded-[var(--radius-md)] bg-[var(--color-primary-tint)] px-4 py-2.5 text-sm font-semibold text-[var(--color-primary)]">
            شكراً على انتظارك — الضغط عالٍ علينا الآن، ونشتغل على طلبك بأسرع ما نقدر.
          </p>
        ) : null}

        {/* PROD-02b — car pickup: the customer tells the shop he parked. One tap,
            idempotent; the shop gets a single push and the orders board badges it. */}
        {pickup && !cancelled && !missing ? (
          <div className="mx-auto mt-4 max-w-sm">
            {arrived ? (
              <p
                role="status"
                className="rounded-[var(--radius-md)] bg-[var(--color-success-tint)] px-4 py-2.5 text-sm font-semibold text-[var(--color-success)]"
              >
                وصلت — بنطلع لك طلبك للسيارة
              </p>
            ) : (
              <button
                type="button"
                disabled={arriving}
                onClick={() => void markArrived()}
                className="btn btn-primary min-h-[52px] w-full disabled:opacity-45"
              >
                {arriving ? 'جاري الإرسال…' : 'وصلت للسيارة'}
              </button>
            )}
            {arriveError ? (
              <p role="alert" className="mt-2 text-caption text-[var(--color-danger)]">
                {arriveError}
              </p>
            ) : null}
          </div>
        ) : null}

        {/* PROD-04 — car pickup pays at the car. If the store has an IBAN the guest
            can transfer and say so; the claim changes no money state. */}
        {pickup && !cancelled && !missing && iban && !paid ? (
          <div className="mx-auto mt-4 max-w-sm rounded-[var(--radius-md)] border border-[var(--color-border)] p-3 text-start">
            <p className="text-label font-bold text-[var(--color-text)]">الدفع بالتحويل على الآيبان</p>
            <div className="mt-2 flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-border-strong)] px-3 py-2">
              <span dir="ltr" className="min-w-0 flex-1 select-all break-all text-small font-semibold tabular-nums">
                {formatIban(iban)}
              </span>
              <button
                type="button"
                onClick={() => void copyIban()}
                className="inline-flex min-h-12 shrink-0 items-center rounded-[var(--radius-md)] border border-[var(--color-primary)] px-3 text-caption font-bold text-[var(--color-primary)]"
              >
                {ibanCopied ? 'تم النسخ' : 'نسخ'}
              </button>
            </div>
            {claimed ? (
              <p
                role="status"
                className="mt-2 rounded-[var(--radius-md)] bg-[var(--color-success-tint)] px-3 py-2 text-caption font-semibold text-[var(--color-success)]"
              >
                وصلنا إشعارك — الموظف يتأكد من التحويل قبل التسليم
              </p>
            ) : (
              <button
                type="button"
                disabled={claimBusy}
                onClick={() => void claimTransfer()}
                className="btn btn-primary mt-2 min-h-[48px] w-full disabled:opacity-45"
              >
                {claimBusy ? 'جاري الإرسال…' : 'أرسلت التحويل'}
              </button>
            )}
            {claimError ? (
              <p role="alert" className="mt-2 text-caption text-[var(--color-danger)]">
                {claimError}
              </p>
            ) : null}
          </div>
        ) : null}

        {cancelled && cancelReason ? (
          <p className="mx-auto mt-3 max-w-sm rounded-[var(--radius-md)] bg-[var(--color-danger-tint)] px-4 py-2.5 text-sm font-semibold text-[var(--color-danger)]">
            السبب: {cancelReason}
          </p>
        ) : null}

        {!cancelled ? (
          <ol className="mt-5 flex items-start justify-between gap-1">
            {STEPS.map((label, index) => {
              const done = index < stepIndex;
              const active = index === stepIndex;
              return (
                <li key={label} className="flex flex-1 flex-col items-center gap-1.5">
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full border-2 text-caption font-bold ${
                      done
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white'
                        : active
                          ? 'border-[var(--color-primary)] bg-[var(--color-primary-tint)] text-[var(--color-primary)]'
                          : 'border-[var(--color-border)] text-[var(--color-text-muted)]'
                    }`}
                  >
                    {done ? <Check className="h-3.5 w-3.5" /> : index + 1}
                  </span>
                  <span
                    className={`text-caption font-semibold ${
                      active ? 'text-[var(--color-text)]' : 'text-[var(--color-text-muted)]'
                    }`}
                  >
                    {label}
                  </span>
                </li>
              );
            })}
          </ol>
        ) : null}

        {!ready && !cancelled ? (
          <p className="mt-4 text-small text-[var(--color-text-secondary)]">
            خلّ الصفحة مفتوحة، وبنناديك أول ما يجهز طلبك.
          </p>
        ) : null}

        {ready ? (
          <p className="mt-4 text-small font-semibold text-[var(--color-text)]">
            تفضّل استلمه من الكاونتر.
          </p>
        ) : null}
      </div>

      {items.length > 0 ? (
        <section
          aria-label="ملخص الطلب"
          className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
        >
          <h2 className="text-caption font-semibold text-[var(--color-text-secondary)]">
            طلبك
          </h2>
          <ul className="mt-1 divide-y divide-[var(--color-border)]">
            {items.map((item, index) => (
              <li
                key={`${item.name}-${index}`}
                className="flex items-center justify-between gap-3 py-2 text-sm"
              >
                <span className="min-w-0 flex-1">{item.name}</span>
                <span className="flex-none text-caption font-semibold text-[var(--color-text-secondary)]">
                  × <span dir="ltr" className="tabular-nums">{item.quantity}</span>
                </span>
              </li>
            ))}
          </ul>
          {total !== null ? (
            <div className="mt-1 flex items-center justify-between border-t border-[var(--color-border)] pt-2.5">
              <span className="text-sm font-semibold">الإجمالي</span>
              <span className="text-base font-bold tabular-nums">
                {formatMoney(total, currency)}
              </span>
            </div>
          ) : null}
        </section>
      ) : null}

      {!soundReady && !cancelled ? (
        <button type="button" onClick={() => void unlockSound()} className="btn btn-secondary w-full">
          <Volume2 className="h-4 w-4" aria-hidden="true" />
          شغّل الصوت عشان تسمع الرنّة
        </button>
      ) : null}

      {banner === 'ask' ? (
        <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
          <p className="text-sm font-bold">خلّنا نناديك حتى والتلفون مقفول</p>
          <p className="mt-1 text-caption text-[var(--color-text-secondary)]">
            إشعار واحد يوصل تلفونك لما يجهز الطلب — بدون تطبيق وبدون حساب.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => void enablePush()}
              disabled={pushBusy}
              className="btn btn-primary flex-1"
            >
              فعّل الإشعارات
            </button>
            <button type="button" onClick={dismissBanner} className="btn btn-ghost">
              لاحقاً
            </button>
          </div>
        </div>
      ) : null}

      {banner === 'install' ? (
        <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
          <p className="text-sm font-bold">خلّنا نناديك حتى والتلفون مقفول</p>
          <p className="mt-1 text-caption text-[var(--color-text-secondary)]">
            على الآيفون: اضغط زر المشاركة بالأعلى ← «إضافة إلى الشاشة الرئيسية»، بعدها بوصلك الإشعار.
          </p>
          <button type="button" onClick={dismissBanner} className="btn btn-ghost mt-3 w-full">
            تمام
          </button>
        </div>
      ) : null}

      {banner === 'done' ? (
        <p className="rounded-[var(--radius-md)] bg-[var(--color-primary-tint)] px-4 py-3 text-center text-sm font-semibold text-[var(--color-primary)]">
          تم — بنناديك على تلفونك.
        </p>
      ) : null}

      <Link className="btn btn-ghost w-full" href={`/${projectSlug}`}>
        الرجوع للمتجر
      </Link>
    </main>
  );
}
