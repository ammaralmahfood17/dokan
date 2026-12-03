import { Num } from './money';

export function ChecklistProgress({ done, total }: { done: number; total: number }) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex items-center gap-3">
      <div
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--color-border)]"
        role="progressbar"
        /* axe `aria-progressbar-name` (serious): a bare progressbar announced «progress bar, 2»
           with no idea of what it measured. */
        aria-label="تقدّم إعداد المتجر"
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuetext={`${done} من ${total}`}
      >
        <div className="h-full rounded-full bg-[var(--color-ink)]" style={{ width: `${pct}%` }} />
      </div>
      {/* The fraction must be ONE bidi run: with «2 / 5» as separate nodes the RTL
          paragraph reordered it to «5 / 2», which is what merchants read on the
          dashboard. bdi dir=ltr keeps «2 / 5» in that order. */}
      <p className="shrink-0 text-caption text-[var(--color-text-secondary)]">
        <bdi dir="ltr">
          <Num>{done}</Num> / <Num>{total}</Num>
        </bdi>
      </p>
    </div>
  );
}
