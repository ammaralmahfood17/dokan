import { Num } from './money';

export function ChecklistProgress({ done, total }: { done: number; total: number }) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex items-center gap-3">
      <div
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--color-border)]"
        role="progressbar"
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={total}
      >
        <div className="h-full rounded-full bg-[var(--color-ink)]" style={{ width: `${pct}%` }} />
      </div>
      <p className="shrink-0 text-caption text-[var(--color-text-secondary)]">
        <Num>{done}</Num> / <Num>{total}</Num>
      </p>
    </div>
  );
}
