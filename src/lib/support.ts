/**
 * One place for the support channel. WhatsApp is the Gulf default, so it is a primary CTA on
 * the landing and on the closed-signup screen — two copies of the number would drift.
 */
export const SUPPORT_WHATSAPP_NUMBER = '97336897959';

/** Footer's phone link — derived from the one number, never retyped. */
export const SUPPORT_PHONE_TEL = `tel:+${SUPPORT_WHATSAPP_NUMBER}`;
export const SUPPORT_PHONE_DISPLAY = `+${SUPPORT_WHATSAPP_NUMBER.slice(0, 3)} ${SUPPORT_WHATSAPP_NUMBER.slice(3, 7)} ${SUPPORT_WHATSAPP_NUMBER.slice(7)}`;

function waUrl(text: string): string {
  return `https://wa.me/${SUPPORT_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

export const SUPPORT_WHATSAPP_URL = waUrl('مرحبا، عندي سؤال عن دكان');

/** Signups are closed (SIGNUP_ENABLED=false) — this CTA replaces the signup form's dead end. */
export const SIGNUP_WHATSAPP_URL = waUrl('أبغى أفتح متجر على دكان');

/** The renewal path for an expired subscription — the page had no way forward at all. */
export const RENEW_WHATSAPP_URL = waUrl('أبغى أجدد اشتراك متجري على دكان');
