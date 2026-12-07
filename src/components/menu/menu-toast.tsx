'use client';

import { useEffect, useSyncExternalStore } from 'react';

/**
 * The customer menu's own toast, ~1KB, replacing `sonner` on the public route.
 *
 * Why: sonner's `<Toaster/>` sat in the ROOT layout, so every public page — the
 * menu a customer opens by scanning a QR on a 4-year-old phone — shipped the
 * library and its hydration for a control the menu uses twice. The dashboard
 * keeps sonner (five screens use it); the menu gets this.
 *
 * API-compatible with the two calls the menu makes (`toast.success` /
 * `toast.error` + `{ duration }`), so the call sites did not change.
 */

type Kind = 'success' | 'error';
type Item = { id: number; kind: Kind; message: string };

const EMPTY: Item[] = [];
let items: Item[] = EMPTY;
let nextId = 1;
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot() {
  return items;
}

/** Exported for menu-toast.test.ts: the store is otherwise only reachable through React. */
export const __toastStore = { subscribe, getToasts: snapshot };

function dismiss(id: number) {
  const timer = timers.get(id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(id);
  }
  items = items.filter((item) => item.id !== id);
  emit();
}

function push(kind: Kind, message: string, options?: { duration?: number }) {
  // Same lifetime the menu passed to sonner: errors linger, successes don't.
  const ttl = options?.duration ?? (kind === 'error' ? 2600 : 1600);
  const id = nextId++;
  items = [...items, { id, kind, message }];
  emit();
  timers.set(id, setTimeout(() => dismiss(id), ttl));
}

export const toast = Object.assign(
  // `toast(msg)` — sonner's neutral form, which the menu uses for the
  // "prices were updated server-side" notice. Rendered in the success tone
  // because the message is informational, not a failure.
  (message: string, options?: { duration?: number }) => push('success', message, options),
  {
    success: (message: string, options?: { duration?: number }) => push('success', message, options),
    error: (message: string, options?: { duration?: number }) => push('error', message, options),
  }
);

export function MenuToaster() {
  const list = useSyncExternalStore(subscribe, snapshot, () => EMPTY);

  useEffect(() => {
    // Timers outlive the component on a fast navigation; clear them on unmount so
    // a dismissed menu cannot leave callbacks writing to a dead subscriber set.
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      items = EMPTY;
    };
  }, []);

  if (!list.length) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-[84px] z-[var(--z-toast)] flex flex-col items-center gap-2 px-4"
    >
      {list.map((item) => (
        <div
          key={item.id}
          className={`max-w-[min(92vw,26rem)] rounded-[var(--radius-md)] px-4 py-2.5 text-center text-small font-semibold text-white ${
            item.kind === 'error' ? 'bg-[var(--color-danger)]' : 'bg-[var(--color-primary)]'
          }`}
        >
          {item.message}
        </div>
      ))}
    </div>
  );
}
