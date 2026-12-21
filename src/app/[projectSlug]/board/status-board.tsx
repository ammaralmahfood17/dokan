'use client';

// Phase 3 — the pickup board. Read-only, public, numbers only.
//
// It keeps the LAST KNOWN board when a poll fails (spec 85 R-4.12): a screen on a wall
// that has been up for 8 hours must never show an error page or an empty wall because
// the wifi blinked. `stale` is the only symptom, and it is one small dot.
//
// Promotion flashes ONCE as a tint that clears after a few seconds — not a loop. A board
// that keeps moving is unreadable from 4 m, which is the whole point of the screen.

import { useEffect, useRef, useState } from 'react';
import { boardNumber } from '@/lib/status-board';

const POLL_MS = 4000;
const FLASH_MS = 6000;

type Board = { ready: number[]; preparing: number[] };

export function StatusBoard({ slug, name }: { slug: string; name: string }) {
  const [board, setBoard] = useState<Board | null>(null);
  const [stale, setStale] = useState(false);
  const [flash, setFlash] = useState<Set<number>>(new Set());
  const previousReady = useRef<Set<number>>(new Set());

  useEffect(() => {
    let cancelled = false;
    let flashTimer: number | undefined;

    const tick = async () => {
      try {
        const res = await fetch(`/api/public/status-board?slug=${encodeURIComponent(slug)}`, {
          cache: 'no-store',
        });
        if (!res.ok) throw new Error('bad response');
        const data = (await res.json()) as Board;
        if (cancelled) return;
        const arrived = data.ready.filter((n) => !previousReady.current.has(n));
        previousReady.current = new Set(data.ready);
        setBoard(data);
        setStale(false);
        if (arrived.length > 0) {
          setFlash(new Set(arrived));
          window.clearTimeout(flashTimer);
          flashTimer = window.setTimeout(() => {
            if (!cancelled) setFlash(new Set());
          }, FLASH_MS);
        }
      } catch {
        if (!cancelled) setStale(true);
      }
    };

    void tick();
    // A board in a background tab (or a browser that was minimised) must not keep
    // spending CPU: the feed is polled only while the tab is visible, and one
    // immediate tick runs when it becomes visible again.
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') void tick();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
      window.clearTimeout(flashTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [slug]);

  const ready = board?.ready ?? [];
  const preparing = board?.preparing ?? [];

  return (
    <main dir="rtl" className="flex min-h-dvh flex-col bg-[var(--color-bg)] text-[var(--color-text)]">
      <header className="flex items-center justify-between gap-4 border-b border-[var(--color-border)] px-6 py-4">
        <div className="min-w-0">
          <h1 className="truncate text-h2 font-bold">{name}</h1>
          <p className="text-caption text-[var(--color-text-secondary)]">
            Orders board · شاشة الطلبات
          </p>
        </div>
        <span
          role="status"
          aria-live="polite"
          className={`flex items-center gap-2 text-caption font-semibold ${
            stale ? 'text-[var(--color-warn)]' : 'text-[var(--color-text-tertiary)]'
          }`}
        >
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              stale ? 'bg-[var(--color-warn)]' : 'bg-[var(--color-success)]'
            }`}
            aria-hidden="true"
          />
          {stale ? 'تحديث…' : 'مباشر'}
        </span>
      </header>

      {board === null ? (
        <div className="flex flex-1 items-center justify-center">
          <p className="text-label text-[var(--color-text-tertiary)]">جارٍ التحميل…</p>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-[3fr_2fr]">
          {/* Ready block — dominant, on the right in RTL (spec 85 R-4.2). */}
          <section
            aria-label="جاهز للاستلام"
            className="flex min-h-0 flex-col rounded-[var(--radius-lg)] border-2 border-[var(--color-success)] bg-[var(--color-success-tint)] p-4"
          >
            <h2 className="mb-3 flex items-baseline gap-2 text-h2 font-black text-[var(--color-success)]">
              جاهز للاستلام
              <span className="text-caption font-semibold text-[var(--color-text-secondary)]">
                Ready
              </span>
            </h2>
            {ready.length === 0 ? (
              <p className="flex flex-1 items-center justify-center text-label font-semibold text-[var(--color-text-secondary)]">
                لا توجد طلبات جاهزة بعد
              </p>
            ) : (
              <ul className="grid list-none grid-cols-2 content-start gap-3 p-0 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
                {ready.map((n) => (
                  <li
                    key={n}
                    dir="ltr"
                    className={`ticket-edge flex items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-surface)] py-2 font-mono font-black tabular-nums text-[var(--color-text)] transition-colors duration-500 ${
                      flash.has(n) ? 'ring-4 ring-[var(--color-success)]' : ''
                    }`}
                    style={{ fontSize: 'clamp(2.5rem, 8vw, 7rem)', lineHeight: 1.1 }}
                  >
                    {boardNumber(n)}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Preparing — a denser, quieter list: it reassures, it does not compete. */}
          <section
            aria-label="قيد التحضير"
            className="flex min-h-0 flex-col rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
          >
            <h2 className="mb-3 flex items-baseline gap-2 text-h3 font-bold text-[var(--color-text-secondary)]">
              قيد التحضير
              <span className="text-caption font-semibold text-[var(--color-text-tertiary)]">
                Preparing
              </span>
            </h2>
            {preparing.length === 0 ? (
              <p className="flex flex-1 items-center justify-center text-label text-[var(--color-text-tertiary)]">
                لا توجد طلبات قيد التحضير
              </p>
            ) : (
              <ul className="grid list-none grid-cols-3 content-start gap-2 p-0 sm:grid-cols-4">
                {preparing.map((n) => (
                  <li
                    key={n}
                    dir="ltr"
                    className="flex items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-bg)] py-1.5 font-mono font-bold tabular-nums text-[var(--color-text-secondary)]"
                    style={{ fontSize: 'clamp(1.5rem, 3.5vw, 3rem)', lineHeight: 1.2 }}
                  >
                    {boardNumber(n)}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      <footer className="border-t border-[var(--color-border)] px-6 py-2 text-center text-caption text-[var(--color-text-tertiary)]">
        الطلب يختفي من الشاشة بعد استلامه — احتفظ برقمك
      </footer>
    </main>
  );
}
