import { cn } from '@/lib/utils';

export function PageHeader({
  title,
  description,
  descriptionClassName,
  action,
  className,
}: {
  title: string;
  description?: string;
  descriptionClassName?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn('mb-8 flex flex-wrap items-center justify-between gap-3', className)}>
      <div className="min-w-0">
        <h1 className="text-h1 font-bold text-[var(--color-text)]">{title}</h1>
        {description && (
          <p className={cn('mt-1 text-small text-[var(--color-text-secondary)]', descriptionClassName)}>
            {description}
          </p>
        )}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </header>
  );
}
