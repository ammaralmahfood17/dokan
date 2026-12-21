'use client';

import { CalendarDays } from 'lucide-react';
import { cn } from '@/lib/utils';

/** DD/MM/YYYY — Latin numerals, never the MM/DD the native control shows. */
export function formatDateDisplay(iso: string): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function DateField({
  value,
  onChange,
  label = 'التاريخ',
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  className?: string;
}) {
  return (
    <div className={cn('relative inline-flex h-12 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-3', className)}>
      <CalendarDays className="h-4 w-4 shrink-0 text-[var(--color-text-secondary)]" aria-hidden="true" />
      <span className="tabular-nums text-small text-[var(--color-text)]" dir="ltr">
        {formatDateDisplay(value)}
      </span>
      <input
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
    </div>
  );
}
