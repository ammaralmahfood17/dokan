import { cn } from '@/lib/utils';
import { Num } from './money';

export function Stepper({
  step,
  total,
  label,
  className,
}: {
  step: number;
  total: number;
  label?: string;
  className?: string;
}) {
  return (
    <div className={cn('space-y-2', className)}>
      <p className="text-caption font-semibold text-[var(--color-text-secondary)]">
        {label ?? (
          <>
            الخطوة <Num>{step}</Num> من <Num>{total}</Num>
          </>
        )}
      </p>
      <div className="flex gap-1.5" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={cn(
              'h-1.5 flex-1 rounded-full',
              i < step ? 'bg-[var(--color-primary)]' : 'bg-[var(--color-border-strong)]'
            )}
          />
        ))}
      </div>
    </div>
  );
}
