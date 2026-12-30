// «باقي كم دقيقة؟» — the customer's wait estimate, decided by a pure function so
// the arithmetic is asserted without a screen.
//
// WHY THIS EXISTS: the estimate used to be a flat 7-day median of creation→«جاهز»,
// and the owner caught it in the field: at 19:00, with a dozen orders on the board,
// the screen still promised «عادةً يجهز خلال ~7 دقيقة», because a median describes a
// quiet afternoon, not the queue standing in front of this customer. A number that
// never moves under load teaches the customer to ignore it.
//
// So the estimate is queue-aware:
//   eta = base prep minutes + (orders ahead ÷ the kitchen's CURRENT pace)
// The pace is measured, never invented: orders that reached «جاهز» inside the
// throughput window, divided by that window. A kitchen with a queue and no
// completions at all is a real state (staff gap, oven down), so it falls back to a
// conservative per-order time instead of dividing by zero.

export const THROUGHPUT_WINDOW_MIN = 30;
/** A longer promise than this is a lie the customer cannot act on. */
export const MAX_ETA_MINUTES = 120;
/** From here on the screen thanks the customer for waiting: the queue is real. */
export const BUSY_ETA_MINUTES = 15;
export const BUSY_QUEUE_LENGTH = 5;
/** No history and no completions — a conservative café drink, never a promise. */
export const FALLBACK_PREP_MINUTES = 8;
export const FALLBACK_MINUTES_PER_ORDER = 4;

export type WaitEstimate = {
  /** Minutes from the moment the order was placed until «جاهز». */
  etaMinutes: number;
  /** True when the shop is under real pressure — the screen says thank you. */
  busy: boolean;
};

export function waitEstimate(input: {
  /** Median minutes from order creation to «ready», or null without history. */
  baseMinutes: number | null;
  /** Orders created BEFORE this one that are still pending/preparing. */
  ahead: number;
  /** Orders that reached «ready» inside the throughput window. */
  served: number;
}): WaitEstimate | null {
  const ahead = Math.max(
    0,
    Math.trunc(Number.isFinite(input.ahead) ? input.ahead : 0)
  );
  const base =
    typeof input.baseMinutes === 'number' && input.baseMinutes > 0 ? input.baseMinutes : null;

  // Nothing measured and nobody in front of him: a countdown would be an invention.
  if (base === null && ahead === 0) return null;

  const served = Math.max(0, Number.isFinite(input.served) ? input.served : 0);
  const perMinute = served / THROUGHPUT_WINDOW_MIN;
  const minutesPerOrder = perMinute > 0 ? 1 / perMinute : FALLBACK_MINUTES_PER_ORDER;

  const prep = base ?? FALLBACK_PREP_MINUTES;
  const eta = Math.min(
    MAX_ETA_MINUTES,
    Math.max(1, Math.ceil(prep + ahead * minutesPerOrder))
  );

  return {
    etaMinutes: eta,
    busy: eta >= BUSY_ETA_MINUTES || ahead >= BUSY_QUEUE_LENGTH,
  };
}

/** What is LEFT, once the order has already been sitting for a while. */
export function remainingMinutes(etaMinutes: number, elapsedMinutes: number): number {
  const elapsed = Number.isFinite(elapsedMinutes) ? Math.max(0, elapsedMinutes) : 0;
  const eta = Number.isFinite(etaMinutes) ? etaMinutes : 0;
  return Math.max(1, Math.ceil(eta - elapsed));
}

/**
 * «قبلك N طلب» — how many orders are ahead of this one, in words the customer reads.
 *
 * Only orders still in the kitchen count (pending + preparing), i.e. the same
 * `ahead` the ETA is computed from: a ready order sitting on the counter is not
 * "before" this one in the kitchen. 0 → «دورك الحين».
 */
export function aheadLine(ahead: number): string | null {
  const n = Number.isFinite(ahead) ? Math.trunc(ahead) : NaN;
  if (!Number.isFinite(n) || n < 0) return null;
  if (n === 0) return 'دورك الحين';
  if (n === 1) return 'قبلك طلب واحد';
  if (n === 2) return 'قبلك طلبان';
  const lastTwo = n % 100;
  if (lastTwo >= 3 && lastTwo <= 10) return `قبلك ${n} طلبات`;
  return `قبلك ${n} طلباً`;
}
