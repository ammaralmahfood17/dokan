import { cn } from '@/lib/utils';
import { ORDER_STATUS_LABELS, type OrderStatus } from '@/lib/types';

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
  className?: string;
}) {
  const tones = {
    neutral: 'bg-[var(--color-surface-sunken)] text-[var(--color-text-secondary)]',
    accent: 'bg-[var(--color-accent-tint)] text-[var(--color-accent)]',
    success: 'bg-[var(--color-success-tint)] text-[var(--color-success)]',
    warning: 'bg-[var(--color-warn-tint)] text-[var(--color-warn)]',
    danger: 'bg-[var(--color-danger-tint)] text-[var(--color-danger)]',
  };
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center rounded-full px-2.5 text-caption font-semibold whitespace-nowrap',
        tones[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

const STATUS_TONE: Record<string, 'neutral' | 'accent' | 'success' | 'warning' | 'danger'> = {
  pending: 'accent',
  preparing: 'warning',
  ready: 'success',
  delivered: 'neutral',
  cancelled: 'danger',
};

/** Status is always colour + word, never colour alone. */
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge tone={STATUS_TONE[status] ?? 'neutral'} className={className}>
      {ORDER_STATUS_LABELS[status as OrderStatus] ?? 'ملغي'}
    </Badge>
  );
}
