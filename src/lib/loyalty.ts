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
