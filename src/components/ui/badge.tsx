import { cn } from '@/lib/utils';
import { ORDER_STATUS_LABELS, type OrderStatus } from '@/lib/types';
import { ORDER_STATUS_TONE, TONE_SURFACE, type StatusTone } from '@/lib/status-tone';

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: React.ReactNode;
  tone?: StatusTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center rounded-full px-2.5 text-caption font-semibold whitespace-nowrap',
        TONE_SURFACE[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

/** Status is always colour + word, never colour alone. */
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge tone={ORDER_STATUS_TONE[status as OrderStatus] ?? 'neutral'} className={className}>
      {ORDER_STATUS_LABELS[status as OrderStatus] ?? 'ملغي'}
    </Badge>
  );
}
