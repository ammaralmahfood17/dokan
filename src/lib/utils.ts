import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';
import { moneyParts } from './money';

/**
 * Merge Tailwind classes safely.
 *
 * The six type roles (text-caption/label/body/h1/h2/display) share the `text-`
 * prefix with colour utilities. Without this registration tailwind-merge treats
 * `text-caption` as a COLOUR and silently drops it whenever `cn()` also merges a
 * `text-[var(--color-…)]` — which is how the phone bottom nav rendered its
 * labels at 14px while the class said 12. Registering them in the font-size
 * group makes `cn` understand the scale it ships.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['caption', 'label', 'body', 'small', 'h1', 'h2', 'h3', 'display'] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Generate a URL-safe slug from Arabic or English text.
 * Improved version:
 * - Better Arabic transliteration
 * - Removes common filler words for nicer slugs (مقهى, cafe, store, etc.)
 * - Shorter output
 * - Falls back to short random
 */
export function generateSlug(input: string): string {
  const arabicToLatin: Record<string, string> = {
    ا: 'a', أ: 'a', إ: 'i', آ: 'a', ب: 'b', ت: 't', ث: 'th',
    ج: 'j', ح: 'h', خ: 'kh', د: 'd', ذ: 'dh', ر: 'r', ز: 'z',
    س: 's', ش: 'sh', ص: 's', ض: 'd', ط: 't', ظ: 'z', ع: 'a',
    غ: 'gh', ف: 'f', ق: 'q', ك: 'k', ل: 'l', م: 'm', ن: 'n',
    ه: 'h', و: 'w', ي: 'y', ى: 'a', ة: 'h', ء: '', ئ: 'y', ؤ: 'w',
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
    '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  };

  let s = (input || '').trim().toLowerCase();

  // Remove common filler words for cleaner slugs
  s = s.replace(/\b(cafe|coffee|shop|store|متجر|مقهى|مطعم|restaurant|café)\b/gi, '');

  s = s
    .split('')
    .map((ch) => arabicToLatin[ch] ?? ch)
    .join('');

  s = s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');

  if (!s) {
    s = `store-${Math.random().toString(36).slice(2, 8)}`;
  }

  return s.slice(0, 40);
}

/**
 * Suggest a unique slug by appending -1, -2... against a list of existing slugs.
 * Lightweight helper for better default suggestions.
 */
/** Decimal places per currency (Gulf): BHD/KWD/OMR = 3, others = 2. */
export const CURRENCY_DECIMALS: Record<string, number> = {
  BHD: 3,
  KWD: 3,
  OMR: 3,
  SAR: 2,
  AED: 2,
  QAR: 2,
};

/** Currency-aware decimals (defaults to 2 for unknown currencies). */
export function currencyDecimals(currency: string): number {
  return CURRENCY_DECIMALS[currency.toUpperCase()] ?? 2;
}

/**
 * Round money to the given decimal places (default 3 = BHD standard).
 * Returns 0 for non-finite. Always pass `decimals` for non-BHD currencies —
 * writing SAR/AED/QAR amounts at 3 decimals persists wrong prices.
 */
export function money(value: number, decimals = 3): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  // A tiny negative amount (-0.0001) rounds to NEGATIVE ZERO, and
  // `Intl.NumberFormat` renders that as "-0.000 BHD" on a customer receipt.
  // `rounded || 0` normalises -0 to 0 while leaving every other value alone
  // (including real negatives, which are legitimate refunds).
  return rounded || 0;
}

/**
 * Format money for display with the currency code, ONCE.
 *
 * v2.0: the value/currency split lives in `moneyParts` (src/lib/money.ts) — the
 * old code formatted a DECIMAL and appended `${currency}` by hand, so any second
 * manual append anywhere produced «1.500 BHD BHD».
 *
 * BIDI: "0.900 BHD" starts with weak digits, so inside an RTL paragraph the bidi
 * algorithm can move the Latin code to the front. The value is wrapped in LRI…PDI
 * (U+2066/U+2069), zero-width characters ignored by screen readers, so it always
 * reads number-then-currency regardless of the caller's direction.
 */
export function formatMoney(value: number, currency = 'BHD'): string {
  // Round first: Intl renders -0.0001 as «-0.000», but a value that rounds to
  // zero is zero and must never read as a refund.
  const n = Number.isFinite(value) ? money(value, currencyDecimals(currency)) : 0;
  const parts = moneyParts(n || 0, currency);
  return `\u2066${parts.value} ${parts.currency}\u2069`;
}

/** Bahrain wall-clock date for a UTC instant.
 *
 * Vercel renders on UTC while the merchant reads Asia/Bahrain (UTC+3), so formatting a date
 * without a timeZone is wrong for three hours every night: 22:00Z is already the NEXT day in
 * Manama. That produced a hydration mismatch on the analytics print header and a one-day-off
 * renewal date in the payment message (audit follow-up 2026-10-25). One helper, one timeZone.
 */
export function formatBahrainDate(
  value: Date | string | number,
  locale = 'ar-BH-u-nu-latn'
): string {
  return new Date(value).toLocaleDateString(locale, { timeZone: 'Asia/Bahrain' });
}

/**
 * Public menu URL. `tableToken` is the table's 128-bit scan token (tables.qrcode) and is
 * what the printed QR encodes — it is REQUIRED for ordering (audit 2026-10-05, T2 #1).
 * Omitting it yields a browse-only link, which the storefront's table picker still uses.
 *
 * The token goes in the FRAGMENT, not the query (F-18): fragments are never sent to the
 * server, so no render, log or Sentry event can contain it. Sheets printed before
 * 2026-10-18 carry `?k=`; the menu is `force-static`, so that query never reaches the render
 * either, and the client reads both.
 */
export function menuPath(projectSlug: string, tableSlug: string, tableToken?: string): string {
  const path = `/${projectSlug}/menu/${tableSlug}`;
  return tableToken ? `${path}#k=${encodeURIComponent(tableToken)}` : path;
}

/** Default table slug from table number */
export function tableSlugFromNumber(number: number): string {
  return `table-${number}`;
}

/** Generate a random QR secret token */
export function generateQrToken(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID().replace(/-/g, '');
  }
  // B8: CSPRNG fallback — Math.random() is not cryptographically secure and
  // must never back a secret token (predictable = forgeable table QR links).
  const buf = new Uint8Array(16);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Telegram link code (audit T2 #7). Was 32 bits, valid for 15 minutes, and a correct guess
 * bound a chat to a store so it would receive every future order alert. Same 128-bit shape as
 * the table scan token, upper-cased because the merchant retypes it into Telegram.
 */
export function generateLinkCode(): string {
  return generateQrToken().toUpperCase();
}

/** Reserved slugs that cannot be used as project slugs */
export const RESERVED_SLUGS = new Set([
  'api',
  'login',
  'register',
  'onboarding',
  'dashboard',
  'admin',
  'auth',
  'kitchen',
  'pos',
  'settings',
  'products',
  'tables',
  'orders',
  'menu',
  'public',
  'assets',
  'icons',
  // Top-level app/ segments (2026-12-05). A store named e.g. «super-admin»
  // slugified into a real route, so the storefront 404'd and every printed QR
  // link dead-ended. src/lib/reserved-slugs.test.ts now derives this list from
  // the filesystem, so the next page cannot be forgotten.
  'super-admin',
  'privacy',
  'terms',
  'store-unavailable',
  'subscription-expired',
  'reset-password',
  'update-password',
]);
export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug.toLowerCase());
}

/**
 * A v4 uuid that works everywhere.
 *
 * The POS idempotency key is validated with a STRICT uuid regex by
 * /api/pos/order, so the old `Date.now()-random` fallback made every sale 400 on
 * browsers without `crypto.randomUUID` (Safari < 15.4, non-secure contexts).
 * `getRandomValues` is the fallback fallback; `Math.random` only when neither
 * exists, which keeps the shape valid even then.
 */
export function newClientRequestId(): string {
  // A local alias keeps TS from narrowing `crypto` to `never` after the
  // `'randomUUID' in crypto` guard (it assumes the full Crypto interface).
  const c = typeof crypto !== 'undefined' ? (crypto as Crypto | undefined) : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();

  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  // Version 4 + RFC 4122 variant.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
