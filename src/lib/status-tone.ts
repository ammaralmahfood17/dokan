import type { OrderStatus } from '@/lib/types';

export type StatusTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

/**
 * ONE colour per order status for every surface — the order badge, the table-session chip,
 * the KDS ticket bar and the landing sample.
 *
 * Before this map the same word wore three colours: the badge painted «قيد الانتظار» pomegranate
 * and «قيد التحضير» amber, the chip painted them amber and blue, and the kitchen painted
 * «قيد التحضير» pomegranate — the action colour used as a state (critique 2027-01-02, F10).
 * A test in `status-tone.test.ts` asserts the surfaces read this map instead of their own.
 */
export const ORDER_STATUS_TONE: Record<OrderStatus, StatusTone> = {
  pending: 'accent',
  preparing: 'warning',
  ready: 'success',
  delivered: 'neutral',
  cancelled: 'danger',
};

/** The tinted-pill look of each tone — defined once, reused by Badge and StatusChip. */
export const TONE_SURFACE: Record<StatusTone, string> = {
  neutral: 'bg-[var(--color-surface-sunken)] text-[var(--color-text-secondary)]',
  accent: 'bg-[var(--color-accent-tint)] text-[var(--color-accent)]',
  success: 'bg-[var(--color-success-tint)] text-[var(--color-success)]',
  warning: 'bg-[var(--color-warn-tint)] text-[var(--color-warn)]',
  danger: 'bg-[var(--color-danger-tint)] text-[var(--color-danger)]',
};
