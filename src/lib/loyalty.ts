// Phase 6 — the stamp card's rules, pure so they can be asserted without a screen.
// The same number lives in the redeem RPC; if one changes, both change.

export const LOYALTY_TARGET = 10;

// GCC country codes. The counter hears a national number one day and an international
// one the next, and both must land on ONE card — the SQL side does exactly this
// (public.loyalty_phone), so the two implementations have to agree.
const GCC_PREFIXES = ['973', '966', '965', '968', '974', '971', '962', '964', '967'];

/** Digits only, with the country code dropped so `+973 3555 1234` === `35551234`. */
export function normalisePhone(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length >= 11 && digits.length <= 13 && GCC_PREFIXES.includes(digits.slice(0, 3))) {
    const rest = digits.slice(3);
    if (rest.length >= 8 && rest.length <= 10) return rest;
  }
  return digits;
}

/** 8..15 digits: an 8-digit Bahraini local number through a full E.164. */
export function isValidPhone(raw: string): boolean {
  const digits = normalisePhone(raw);
  return digits.length >= 8 && digits.length <= 15;
}

export type Progress = {
  /** Boxes filled on the current card (capped at the target). */
  filled: number;
  /** Stamps still needed for the next reward (0 when one is ready). */
  remaining: number;
  /** A reward can be taken right now. */
  ready: boolean;
};

export function rewardProgress(balance: number): Progress {
  const safe = Number.isFinite(balance) ? Math.max(0, Math.trunc(balance)) : 0;
  return {
    filled: Math.min(safe, LOYALTY_TARGET),
    remaining: Math.max(0, LOYALTY_TARGET - safe),
    ready: safe >= LOYALTY_TARGET,
  };
}

// ---------------------------------------------------------------------------
// Phase 7 — gifts and prepaid packages (Wave 1). Same discipline as above: the
// rules that the RPC enforces are mirrored here so the button and the refusal
// cannot disagree.
// ---------------------------------------------------------------------------

/** One gift moves at most ten stamps — the same ceiling the CHECK holds. */
export const GIFT_MAX_STAMPS = 10;

/** A gift code is six digits: it is read aloud at a counter. */
export function isValidGiftCode(raw: string): boolean {
  return /^[0-9]{6}$/.test(raw.trim());
}

/** 1..10, whole. Returns the value to send or null when the field is not usable. */
export function parseGiftStamps(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^[0-9]{1,2}$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (value < 1 || value > GIFT_MAX_STAMPS) return null;
  return value;
}

/** The gift is worth showing only while it is unclaimed and inside its window. */
export type GiftState = 'open' | 'claimed' | 'expired';

export function giftState(
  gift: { claimed_at: string | null; expires_at: string },
  now: number = Date.now(),
): GiftState {
  if (gift.claimed_at) return 'claimed';
  return new Date(gift.expires_at).getTime() < now ? 'expired' : 'open';
}
