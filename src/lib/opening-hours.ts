/**
 * Opening hours (PROD-02a, 2026-12-31).
 *
 * Shape stored in `projects.opening_hours` (jsonb, NULL = no hours = always open):
 *
 *   { "periods": [ { "days": [1,2,3,4,5], "open": "09:00", "close": "23:00" },
 *                  { "days": [4], "open": "20:00", "close": "02:00" } ] }
 *
 * - days: 0 = Sunday … 6 = Saturday, in Asia/Bahrain (the store's clock, not the
 *   device's — a customer in another timezone must still see the shop's real status).
 * - close < open means the period crosses midnight: it runs on the listed day until
 *   24:00 and continues on the NEXT day until `close`.
 * - Several periods per day are allowed (a midday break).
 * - A store that never sets hours stays open — the pre-2026-12-31 behaviour.
 *
 * The same function is the server gate (`/api/public/order`) and the client badge
 * (menu header), so the two can never disagree.
 */

export const BAHRAIN_TZ = 'Asia/Bahrain';

export type OpeningPeriod = { days: number[]; open: string; close: string };
export type OpeningHours = { periods: OpeningPeriod[] };

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DAY_NAMES_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export function toMinutes(hhmm: string): number {
  const m = hhmm.match(TIME);
  if (!m) return NaN;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Validate + normalise whatever came out of jsonb. Returns null when nothing usable. */
export function parseOpeningHours(raw: unknown): OpeningHours | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;
  const periods = (raw as { periods?: unknown }).periods;
  if (!Array.isArray(periods)) return null;

  const out: OpeningPeriod[] = [];
  for (const item of periods) {
    if (!item || typeof item !== 'object') continue;
    const { days, open, close } = item as { days?: unknown; open?: unknown; close?: unknown };
    if (typeof open !== 'string' || typeof close !== 'string') continue;
    if (!TIME.test(open) || !TIME.test(close) || open === close) continue;
    if (!Array.isArray(days)) continue;
    const validDays = [...new Set(days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
    if (validDays.length === 0) continue;
    out.push({ days: validDays, open, close });
  }
  return out.length > 0 ? { periods: out } : null;
}

/** The shop's local weekday + minutes-since-midnight for an instant. */
export function localDayAndMinutes(now: Date, timeZone: string = BAHRAIN_TZ): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const dayIdx: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    day: dayIdx[get('weekday')] ?? 0,
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
  };
}

function periodCovers(period: OpeningPeriod, day: number, minutes: number): boolean {
  const open = toMinutes(period.open);
  const close = toMinutes(period.close);
  if (!Number.isFinite(open) || !Number.isFinite(close)) return false;
  if (open < close) {
    return period.days.includes(day) && minutes >= open && minutes < close;
  }
  // Crosses midnight: listed day from `open` to 24:00, next day from 00:00 to `close`.
  if (period.days.includes(day) && minutes >= open) return true;
  const previousDay = (day + 6) % 7;
  return period.days.includes(previousDay) && minutes < close;
}

/** Open for orders right now? No hours configured ⇒ always open. */
export function isOpenAt(hours: OpeningHours | null, now: Date, timeZone: string = BAHRAIN_TZ): boolean {
  if (!hours || hours.periods.length === 0) return true;
  const { day, minutes } = localDayAndMinutes(now, timeZone);
  return hours.periods.some((p) => periodCovers(p, day, minutes));
}

/** «09:00 – 23:00» (the dash is a plain en dash, direction-neutral). */
export function formatPeriod(period: Pick<OpeningPeriod, 'open' | 'close'>): string {
  return `${period.open} – ${period.close}`;
}

/**
 * Human line for the closed banner / settings: what today and tomorrow look like.
 * Returns null when the store has no hours (always open).
 */
export function todayHoursSummary(
  hours: OpeningHours | null,
  now: Date,
  timeZone: string = BAHRAIN_TZ
): string | null {
  if (!hours || hours.periods.length === 0) return null;
  const { day } = localDayAndMinutes(now, timeZone);
  const today = hours.periods.filter((p) => p.days.includes(day)).sort((a, b) => a.open.localeCompare(b.open));
  if (today.length === 0) return 'اليوم مغلق';
  return `اليوم: ${today.map(formatPeriod).join(' · ')}`;
}

/** Days label for the settings list: «الخميس · الجمعة» (kept short on purpose). */
export function daysLabel(days: number[]): string {
  return [...days].sort().map((d) => DAY_NAMES_AR[d] ?? String(d)).join(' · ');
}

/** Is this payload worth saving at all? (reject: empty days, equal times, bad format) */
export function isValidPeriods(periods: OpeningPeriod[]): boolean {
  return periods.every(
    (p) => p.days.length > 0 && TIME.test(p.open) && TIME.test(p.close) && p.open !== p.close
  );
}
