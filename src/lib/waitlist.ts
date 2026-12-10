/**
 * Phase 8 — the queue's rules, pure (Wave 2, 2026-12-10).
 *
 * The RPC is the authority; these helpers only make sure the screen never offers
 * something the database will refuse, and that the customer reads a sentence
 * instead of a status code.
 */

export type WaitStatus = 'waiting' | 'called' | 'seated' | 'no_show' | 'cancelled';

export const WAIT_STATUS_LABEL: Record<WaitStatus, string> = {
  waiting: 'في الانتظار',
  called: 'دورك — توجّه للكاشير',
  seated: 'تم الجلوس',
  no_show: 'لم تحضر',
  cancelled: 'أُلغي',
};

/** 1..30, whole — the same bounds the CHECK holds. */
export function isValidPartySize(raw: string): boolean {
  if (!/^[0-9]{1,2}$/.test(raw.trim())) return false;
  const value = Number(raw.trim());
  return value >= 1 && value <= 30;
}

/**
 * How the customer reads their place: «أنت الثالث» beats «ahead: 2». Zero ahead
 * means they are next, which is a different sentence from «first in line».
 */
export function positionLabel(position: number | null): string {
  if (position === null) return '';
  if (position === 0) return 'أنت التالي';
  if (position === 1) return 'أمامك شخص واحد';
  if (position === 2) return 'أمامك شخصان';
  return `أمامك ${position} أشخاص`;
}

/** The link is on the customer's phone, so the token travels in the hash-like query. */
export function waitLink(slug: string, token?: string): string {
  const base = `/${slug}/wait`;
  return token ? `${base}?t=${encodeURIComponent(token)}` : base;
}
