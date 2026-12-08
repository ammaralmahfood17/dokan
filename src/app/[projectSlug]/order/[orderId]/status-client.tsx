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
  urlBase64ToUint8Array,
  type PagerPhase,
} from '@/lib/order-pager';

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
};

function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(display-mode: standalone)').matches;
}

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
}: {
  projectSlug: string;
  orderId: string | null;
  storeName: string;
}) {
  const [status, setStatus] = useState<OrderStatus | null>(null);
  const [orderNumber, setOrderNumber] = useState<number | null>(null);
  const [cancelReason, setCancelReason] = useState<string | null>(null);
  const [lost, setLost] = useState(false);
  const [missing, setMissing] = useState(false);
  const [soundReady, setSoundReady] = useState(false);
  const [banner, setBanner] = useState<Banner>('hidden');
  const [pushBusy, setPushBusy] = useState(false);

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
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setBanner('hidden');
        try {
          localStorage.setItem(PROMPT_KEY, 'denied');
        } catch {
          // ignore
        }
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!key) return;

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        // The helper allocates this buffer itself, so the ArrayBuffer assertion is
        // exact — the DOM signature only accepts ArrayBuffer, never SharedArrayBuffer.
        applicationServerKey: urlBase64ToUint8Array(key).buffer as ArrayBuffer,
      });

      const res = await fetch('/api/public/push/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ orderId, subscription: subscription.toJSON() }),
      });

      setBanner(res.ok ? 'done' : 'hidden');
      try {
        localStorage.setItem(PROMPT_KEY, '1');
      } catch {
        // ignore
      }
    } catch {
      setBanner('hidden');
    } finally {
      setPushBusy(false);
    }
  }, [orderId]);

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
  const activeLabel = phase ? PHASE_LABEL[phase] : 'جارٍ التحقق من حالة طلبك';

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-5 px-5 py-10">
      <header className="text-center">
        <p className="text-caption font-semibold text-[var(--color-text-secondary)]">{storeName}</p>
        <h1 className="mt-1 text-xl font-bold">
          {orderNumber !== null ? `طلب رقم ${orderNumber}` : 'طلبك'}
        </h1>
      </header>

      <div
        className={`rounded-[var(--radius-md)] border bg-[var(--color-surface)] p-5 text-center ${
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
