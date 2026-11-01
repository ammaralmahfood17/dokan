'use client';

import { cn } from '@/lib/utils';

/** Switch — 48×28, ink when on. The thumb is positioned with flex START/END,
 *  so RTL mirrors it without a translate-x hack. */
export function Switch({
  checked,
  onChange,
  disabled,
  id,
  'aria-label': ariaLabel,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border-2 border-transparent px-0.5 transition-colors duration-[var(--motion-fast)]',
        checked ? 'justify-end bg-[var(--color-ink)]' : 'justify-start bg-[var(--color-border-strong)]',
        disabled && 'cursor-not-allowed opacity-50'
      )}
    >
      <span className="pointer-events-none inline-block h-[22px] w-[22px] rounded-full bg-white transition-transform duration-[var(--motion-fast)]" />
    </button>
  );
}
