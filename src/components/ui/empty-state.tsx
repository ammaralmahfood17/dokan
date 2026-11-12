'use client';

import { cn } from '@/lib/utils';
import { ReactNode } from 'react';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'card empty flex flex-col items-center justify-center py-10 text-center',
        className
      )}
    >
      {icon && <div className="mb-4 text-[var(--color-primary)]">{icon}</div>}
      {/* h2, not h3: an empty state is usually the primary content heading under the
          page's single h1 (e.g. «ما فيه طاولات بعد»), so h3 would skip a level. The
          `text-base` class pins the visual size, so the change is semantic only. */}
      <h2 className="mb-2 text-base font-bold text-[var(--color-text)]">{title}</h2>
      {description && (
        <p className="mb-5 max-w-[260px] text-sm text-[var(--color-text-secondary)]">
          {description}
        </p>
      )}
      {action && <div>{action}</div>}
    </div>
  );
}
