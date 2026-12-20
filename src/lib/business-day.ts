/**
 * The shop's trading day, mirrored from `public.business_date()` in SQL.
 *
 * A café that trades past midnight sets `projects.day_end_hour` (0–23) so the
 * shift stays one day. The date is the Asia/Bahrain calendar date shifted back
 * by that hour — the same arithmetic the database does, so the menu, the POS
 * and the order RPC agree on «today» without an extra round-trip.
 *
 * Asia/Bahrain is UTC+3 with no DST; the timezone is still applied explicitly
 * because Vercel's runtime clock is UTC.
 */
const TZ = 'Asia/Bahrain';

export function businessDateFor(
  dayEndHour: number | null | undefined,
  now: Date = new Date()
): string {
  const shifted = new Date(now.getTime() - (dayEndHour ?? 0) * 3_600_000);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(shifted);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${pick('year')}-${pick('month')}-${pick('day')}`;
}
