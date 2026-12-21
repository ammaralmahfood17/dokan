'use client';

import { cn } from '@/lib/utils';
import { Num } from './money';

export function FilterChip({
  selected,
  onClick,
  children,
  count,
  className,
}: {
  selected?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  count?: number;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        'inline-flex h-12 shrink-0 items-center gap-1.5 rounded-full border px-4 text-small font-semibold transition-colors',
        selected
          ? 'border-[var(--color-ink)] bg-[var(--color-ink)] text-white'
          : 'border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text)] hover:bg-[var(--color-hover)]',
        className
      )}
    >
      {children}
      {typeof count === 'number' && (
        <Num className={cn('text-caption', selected ? 'text-white/80' : 'text-[var(--color-text-secondary)]')}>
          {count}
        </Num>
      )}
    </button>
  );
}
