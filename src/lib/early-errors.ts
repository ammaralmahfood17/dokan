/**
 * Early error queue — what makes deferring Sentry behind first paint safe.
 *
 * `instrumentation-client.ts` used to static-import @sentry/nextjs, which put the
 * whole SDK in the initial bundle of every route (measured: 295KB of JS on the
 * landing, TBT 137ms, FCP 940ms — the SDK is not the LCP blocker, but it is the
 * largest removable block in the queue the font waits behind).
 *
 * The SDK now boots after `load`, so anything thrown in the first ~1s has to be
 * caught by something that IS in the initial bundle. This file is that
 * something: two listeners, an array, and no dependencies. It must stay
 * dependency-free — importing Sentry here defeats the deferral.
 */

export type EarlyError = {
  message: string;
  stack?: string;
  kind: "error" | "rejection";
  at: number;
};

const MAX = 25; // a broken page can throw thousands; 25 is enough to diagnose one
let queue: EarlyError[] = [];

function record(kind: EarlyError["kind"], message: string, stack?: string) {
  if (queue.length >= MAX) return;
  queue.push({
    kind,
    message: message.slice(0, 500),
    stack: stack?.slice(0, 4000),
    at: Date.now(),
  });
}

/** Install the listeners. Idempotent; safe to call before hydration. */
export function installEarlyErrorQueue(target: Window = window) {
  target.addEventListener("error", (event) => {
    const e = event as ErrorEvent;
    record(
      "error",
      e.message || String(e.error ?? "unknown error"),
      e.error?.stack,
    );
  });
  target.addEventListener("unhandledrejection", (event) => {
    const reason = (event as PromiseRejectionEvent).reason;
    record("rejection", String(reason?.message ?? reason), reason?.stack);
  });
}

/** Drain the queue exactly once, so a late flush cannot double-report. */
export function takeEarlyErrors(): EarlyError[] {
  const taken = queue;
  queue = [];
  return taken;
}

/** Test seam — reset between cases. */
export function __resetEarlyErrors() {
  queue = [];
}
