'use client';

import { Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * SearchInput — the icon lives in a real inset-inline-start gutter and the input
 * pads that gutter, so RTL no longer puts the magnifier on top of the value.
 */
export function SearchInput({
  value,
  onChange,
  placeholder,
  className,
  id,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
  id?: string;
  'aria-label'?: string;
}) {
  return (
    <div className={cn('relative', className)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[var(--color-text-secondary)]"
        style={{ insetInlineStart: 14 }}
      />
      <input
        id={id}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className="input ps-11 pe-10"
        style={{ paddingInlineStart: 44 }}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="مسح البحث"
          className="absolute inset-inline-end-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text-secondary)] hover:bg-[var(--color-hover)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
