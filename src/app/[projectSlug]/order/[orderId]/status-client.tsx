'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell, Check, Clock, Volume2 } from 'lucide-react';
import type { OrderStatus } from '@/lib/types';
import {
  keeperPlan,
  keeperPollDelayMs,
  keeperWatchdogDue,
  KEEPER_WATCHDOG_MS,
  nextRingIn,
  pagerPhase,
  pagerStepIndex,
  permissionPlan,
  POLL_SLOW_MS,
  RING_GAP_MS,
  RING_MAX_MS,
  ringPattern,
  shouldAlert,
  type GuestReach,
  type PagerPhase,
} from '@/lib/order-pager';
import { isIosDevice, isStandalone, subscribeGuestPush } from '@/lib/guest-push-client';
import {
  createKeeper,
  dismissKeeperOrder,
  keeperDismissed,
  keeperWanted,
  rememberKeeper,
  type Keeper,
} from '@/lib/guest-keeper';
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

const STEPS = ['قيد الانتظار', 'قيد التحضير', 'جاهز', 'تم التسليم'] as const;
const PROMPT_KEY = 'dokan-pager-prompt';
const SOUND_KEY = 'dokan-pager-sound';

type Banner = 'hidden' | 'ask' | 'done';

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
  done: 'تم التسليم',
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
  const keeperRef = useRef<Keeper | null>(null);
  /** The guest pressed «أوقفت التنبيه»: no more rings for this order, poll stays slow. */
  const silencedRef = useRef(false);
  const [ringSilenced, setRingSilenced] = useState(false);
  /** The poll the keeper re-runs when the audio comes back — see the keeper block. */
  const pollNowRef = useRef<() => void>(() => {});
  /** Which channel this device has: push, the keeper, or none (order-pager.ts). */
  const [reach, setReach] = useState<GuestReach>('none');
  const [keeperOn, setKeeperOn] = useState(false);

  const phase = status ? pagerPhase(status) : null;

  /* ------------------------------------------------------------------ poll */

  useEffect(() => {
    if (!orderId) return;

    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let failures = 0;
    let lastPollAt = 0;
    let plannedMs = 0;
    /** When this page first saw the order as ready — the ring window starts here. */
    let readyAt = 0;
    const startedAt = Date.now();

    const schedule = () => {
      if (stopped) return;
      const plan = keeperPollDelayMs(document.hidden, attempt, Date.now() - startedAt, failures);
      plannedMs = plan;
      timer = setTimeout(check, plan);
    };

    const check = async () => {
      lastPollAt = Date.now();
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
        if (next === 'ready') {
          // Ring, and come back while the order still stands at the counter:
          // 10 s on, 12 s off, for five minutes (order-pager.ts). One 10 s ring
          // was easy to miss — estikana hands a ready order over in 15–115 s and
          // the guest may have stepped away; the window ends by itself so a
          // forgotten order is not a ringing phone all evening.
          const number = typeof data.orderNumber === 'number' ? data.orderNumber : null;
          if (readyAt === 0) readyAt = Date.now();
          if (silencedRef.current || nextRingIn(Date.now() - readyAt) === null) {
            // No more rings: the guest pressed «أوقفت التنبيه», or the five-minute
            // window is over. Still watch slowly so the delivered tick lands.
            plannedMs = POLL_SLOW_MS;
            timer = setTimeout(check, plannedMs);
            return;
          }
          keeperRef.current?.ring(next, number);
          plannedMs = RING_MAX_MS + RING_GAP_MS;
          timer = setTimeout(check, plannedMs);
          return;
        }
        if (next === 'done' || next === 'cancelled') {
          // The guest has the order (or the shop cancelled it): silence the pager.
          keeperRef.current?.stop();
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
    // The keeper is what makes a poll loop possible at all on a locked phone —
    // and if that loop ever dies (a frozen tab, a killed timer) the lock screen
    // would keep saying «قيد التحضير» forever. Re-ask on a slow tick.
    const watchdog = setInterval(() => {
      if (stopped) return;
      if (keeperWatchdogDue(lastPollAt, plannedMs, Date.now(), true)) void check();
    }, KEEPER_WATCHDOG_MS);

    pollNowRef.current = () => {
      void check();
    };
    void check();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      clearInterval(watchdog);
      document.removeEventListener('visibilitychange', onVisible);
      pollNowRef.current = () => {};
    };
  }, [orderId, projectSlug]);

  /* --------------------------------------------------------------- the keeper */

  /**
   * Why this exists: iOS delivers Web Push only to a home-screen install, so an
   * iPhone Safari tab had NO channel at all — «نناديك حتى والتلفون مقفول» was a
   * promise the page could not keep (order-pager.ts). A looping, near-silent
   * audio element keeps the tab running after the screen locks, so the poll
   * above keeps polling and the ring below can reach a locked phone.
   */
  useEffect(() => {
    if (!orderId) return;
    const keeper = createKeeper({
      storeName,
      // Called when the audio comes back (something else had taken it): the order
      // may have turned ready while the page was muted.
      onResume: () => pollNowRef.current(),
    });
    keeperRef.current = keeper;
    return () => {
      keeper?.stop();
      keeperRef.current = null;
    };
  }, [orderId, storeName]);

  /** The lock-screen text follows the state, number and all. */
  useEffect(() => {
    if (phase) keeperRef.current?.updateMedia(phase, orderNumber);
  }, [phase, orderNumber]);

  /** The chip's honesty is a browser fact, not a click we can trust. */
  useEffect(() => {
    const timer = setInterval(() => setKeeperOn(keeperRef.current?.isOn() ?? false), 2_000);
    return () => clearInterval(timer);
  }, []);

  /**
   * Something paused the keeper (a video, a call, the lock screen's own button).
   * The guest's next touch anywhere puts it back — he never has to find the button
   * again.
   */
  useEffect(() => {
    if (!orderId) return;
    // Once the order is delivered (or cancelled) — or the guest silenced the
    // pager — a stray tap must not wake the keeper back up.
    if (phase === 'done' || phase === 'cancelled' || silencedRef.current) return;
    const onPointerDown = () => {
      const keeper = keeperRef.current;
      if (!keeperWanted(orderId) || !keeper) return;
      keeper.rearm();                // the ring is armed and silent: the guest's touch is try two
      if (keeper.isOn()) return;
      keeper.start();
    };
    document.addEventListener('pointerdown', onPointerDown, { capture: true });
    return () => document.removeEventListener('pointerdown', onPointerDown, { capture: true });
  }, [orderId, phase]);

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
      const keeper = keeperRef.current;
      // One ring, from whichever channel this device has. The keeper is the only
      // one that can reach a LOCKED phone, so it wins when it is running.
      if (keeper?.isOn()) keeper.ring(phase, orderNumber);
      else void playRing();
    }
    prevPhaseRef.current = phase;
  }, [phase, orderNumber, playRing]);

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
      const supported =
        'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
      const isIos = isIosDevice();
      const installed = isStandalone();
      const channel = keeperPlan({
        isIos,
        installed,
        supported,
        // Blocked is final: no prompt can come back. The keeper is the channel.
        pushBlocked: supported && Notification.permission === 'denied',
      });
      setReach(channel);
      // An iPhone tab cannot be asked for push at all (permissionPlan says so),
      // and it used to get nothing. It has the keeper — and the keeper is
      // per-page: it needs a touch to start and does not survive a reload, so
      // EVERY new order needs its own «شغّل البيجر». The old global prompt key
      // hid this ask forever after the first order (or the first «لاحقاً»),
      // leaving repeat guests with no pager and no button — 2027-01-01.
      if (channel === 'keeper') {
        // A guest who switched the pager on before: try to bring it back with no
        // tap at all. Safari may refuse a sound nobody touched — then we ask,
        // exactly like a first visit.
        let remembered = false;
        try {
          remembered = localStorage.getItem(PROMPT_KEY) === '1';
        } catch {
          // storage blocked: fall through to the ask
        }
        if (remembered && !keeperWanted(orderId) && !keeperDismissed(orderId)) {
          const keeper = keeperRef.current;
          keeper?.start();
          window.setTimeout(() => {
            if (keeper?.isOn()) {
              rememberKeeper(orderId);
              setKeeperOn(true);
              setBanner('done');
            } else if (!keeperDismissed(orderId)) {
              setBanner('ask');
            }
          }, 800);
          return;
        }
        if (!keeperWanted(orderId) && !keeperDismissed(orderId)) setBanner('ask');
        return;
      }
      try {
        if (localStorage.getItem(PROMPT_KEY)) return;
      } catch {
        // storage blocked: show the banner rather than hide a feature
      }
      const plan = permissionPlan({ isIos, installed, supported });
      if (plan.action !== 'ask') return;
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

  /**
   * «شغّل البيجر» — the one channel an iPhone Safari tab has. It MUST run inside
   * this click: Safari refuses a `play()` it did not see a gesture for, and the
   * keeper would then silently never exist.
   */
  const enableKeeper = useCallback(() => {
    if (!orderId) return;
    const keeper = keeperRef.current;
    keeper?.start();
    rememberKeeper(orderId);
    setBanner('done');
    // `play()` is asynchronous: ask the element itself shortly after, instead of
    // claiming on its behalf.
    const check = () => setKeeperOn(keeper?.isOn() ?? false);
    check();
    setTimeout(check, 600);
    try {
      localStorage.setItem(PROMPT_KEY, '1');
    } catch {
      // storage blocked: the keeper still works for this visit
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
    // Per order: tomorrow's order deserves its own ask, not a silent evening.
    dismissKeeperOrder(orderId);
  }, [orderId]);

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
  const delivered = phase === 'done';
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
              // A delivered order is finished: its last step is a tick, not a number.
              const done = index < stepIndex || (delivered && index === stepIndex);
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
            خلّ الصفحة مفتوحة (تقدر تقفل جوالك)، وبنناديك أول ما يجهز طلبك.
          </p>
        ) : null}

        {phase === 'ready' ? (
          <p className="mt-4 text-small font-semibold text-[var(--color-text)]">
            تفضّل استلمه من الكاونتر.
          </p>
        ) : null}

        {phase === 'ready' && reach === 'keeper' && !ringSilenced ? (
          <button
            type="button"
            onClick={() => {
              silencedRef.current = true;
              setRingSilenced(true);
              keeperRef.current?.silence();
            }}
            className="btn btn-ghost mt-2 w-full"
          >
            أوقفت التنبيه — أنا هنا
          </button>
        ) : null}

        {delivered ? (
          <p className="mt-4 text-small font-semibold text-[var(--color-text)]">
            بالعافية — نتمنى لك وجبة طيبة.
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

      {reach === 'keeper' && keeperOn && !ready && !cancelled ? (
        <p className="flex items-center justify-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--color-primary-tint)] px-4 py-2.5 text-caption font-semibold text-[var(--color-primary)]">
          <Bell className="h-4 w-4" aria-hidden="true" />
          البيجر شغّال — بنناديك حتى والتلفون مقفول
        </p>
      ) : null}

      {!soundReady && !cancelled && !ready && reach !== 'keeper' ? (
        <button type="button" onClick={() => void unlockSound()} className="btn btn-secondary w-full">
          <Volume2 className="h-4 w-4" aria-hidden="true" />
          شغّل الصوت عشان تسمع الرنّة
        </button>
      ) : null}

      {banner === 'ask' && !ready && !cancelled ? (
        <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
          <p className="text-sm font-bold">خلّنا نناديك حتى والتلفون مقفول</p>
          <p className="mt-1 text-caption text-[var(--color-text-secondary)]">
            {reach === 'keeper'
              ? 'رنّة وحدة توصل تلفونك لما يجهز الطلب — بدون تطبيق وبدون حساب.'
              : 'إشعار واحد يوصل تلفونك لما يجهز الطلب — بدون تطبيق وبدون حساب.'}
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={reach === 'keeper' ? enableKeeper : () => void enablePush()}
              disabled={reach === 'keeper' ? false : pushBusy}
              className="btn btn-primary flex-1"
            >
              {reach === 'keeper' ? 'شغّل البيجر' : 'فعّل الإشعارات'}
            </button>
            <button type="button" onClick={dismissBanner} className="btn btn-ghost">
              لاحقاً
            </button>
          </div>
        </div>
      ) : null}

      {banner === 'done' && !ready && !cancelled ? (
        <p className="rounded-[var(--radius-md)] bg-[var(--color-primary-tint)] px-4 py-3 text-center text-sm font-semibold text-[var(--color-primary)]">
          {reach === 'keeper' ? 'تم — البيجر شغّال، بنناديك على تلفونك.' : 'تم — بنناديك على تلفونك.'}
        </p>
      ) : null}

      <Link
        className={`${delivered ? 'btn btn-primary' : 'btn btn-ghost'} w-full`}
        href={`/${projectSlug}`}
      >
        {delivered ? 'اطلب مرة ثانية' : 'الرجوع للمتجر'}
      </Link>
    </main>
  );
}
