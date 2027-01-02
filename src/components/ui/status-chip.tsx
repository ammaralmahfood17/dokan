'use client';

import { cn } from '@/lib/utils';
import { ORDER_STATUS_LABELS, type OrderStatus } from '@/lib/types';
import { ORDER_STATUS_TONE, TONE_SURFACE } from '@/lib/status-tone';

/**
 * StatusChip — single source of truth for order-status labels & pill styling.
 *
 * Arabic labels come from `ORDER_STATUS_LABELS` (lib/types.ts), the SAME map
 * orders-client uses, so every screen spells a status identically.
 *
 * Colour comes from `ORDER_STATUS_TONE` (lib/status-tone.ts) — the same map the order badge,
 * the KDS ticket bar and the landing sample read (critique 2027-01-02, F10). It used to
 * disagree with the badge: pending amber here, pomegranate there.
 */
export function StatusChip({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const base =
    'inline-block rounded-full px-2.5 py-0.5 text-caption font-semibold whitespace-nowrap';

  return (
    <span
      className={cn(
        base,
        TONE_SURFACE[ORDER_STATUS_TONE[status as OrderStatus] ?? 'danger'],
        className
      )}
    >
      {ORDER_STATUS_LABELS[status as OrderStatus] ?? 'ملغي'}
    </span>
  );
}