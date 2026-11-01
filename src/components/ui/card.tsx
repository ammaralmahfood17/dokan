import { cn } from '@/lib/utils';

export function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('card p-6', className)}>{children}</div>;
}

export function StatCard({
  label,
  value,
  hint,
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('card p-6', className)}>
      <p className="text-small text-[var(--color-text-secondary)]">{label}</p>
      <p className="mt-2 text-h2 font-bold text-[var(--color-text)]">{value}</p>
      {hint && <p className="mt-1 text-caption text-[var(--color-text-secondary)]">{hint}</p>}
    </div>
  );
}
