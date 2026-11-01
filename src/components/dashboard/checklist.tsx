// D1: Setup checklist section — extracted from dashboard/page.tsx.
// v2.0: ChecklistProgress carries «done / total» inside <bdi dir=ltr>, and a
// completed row is a check + muted text — never a strikethrough.
import Link from 'next/link';
import { Check, ChevronLeft } from 'lucide-react';
import { ChecklistProgress } from '@/components/ui/checklist-progress';

type ChecklistItem = { id: string; label: string; href: string; done: boolean };

export function ChecklistSection({
  checklist,
  doneCount,
  allDone,
}: {
  checklist: ChecklistItem[];
  doneCount: number;
  allDone: boolean;
}) {
  if (allDone) {
    return (
      <section className="mb-6 rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-6 text-center">
        <Check className="mx-auto h-5 w-5 text-[var(--color-success)]" aria-hidden="true" />
        <h2 className="mt-2 text-h3 font-semibold text-[var(--color-text)]">
          متجرك جاهز لاستقبال الطلبات
        </h2>
        <p className="mt-1 text-small text-[var(--color-text-secondary)]">
          اكتملت كل خطوات الإعداد — الطلبات توصل للوحة والمطبخ مباشرة.
        </p>
        <Link href="/dashboard/pos" className="btn btn-secondary mt-4">
          افتح نقطة البيع
        </Link>
      </section>
    );
  }

  return (
    <section className="mb-6 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="border-b border-[var(--color-border)] px-5 py-4">
        <h2 className="text-h3 font-semibold text-[var(--color-text)]">قائمة الإعداد</h2>
        <p className="mt-0.5 text-small text-[var(--color-text-secondary)]">
          خطوات قصيرة حتى يصير متجرك جاهز للطلبات.
        </p>
        <div className="mt-3">
          <ChecklistProgress done={doneCount} total={checklist.length} />
        </div>
      </div>

      <ul>
        {checklist.map((item) => (
          <li key={item.id} className="border-b border-[var(--color-border)] last:border-b-0">
            <Link
              href={item.href}
              className="flex min-h-14 items-center gap-3 px-5 py-3 transition-colors duration-[var(--motion-fast)] hover:bg-[var(--color-hover)]"
            >
              <span
                aria-hidden="true"
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                  item.done
                    ? 'border-[var(--color-success)] text-[var(--color-success)]'
                    : 'border-[var(--color-border-strong)]'
                }`}
              >
                {item.done && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
              </span>
              <span
                className={`flex-1 text-label ${
                  item.done
                    ? 'text-[var(--color-text-secondary)]'
                    : 'font-semibold text-[var(--color-text)]'
                }`}
              >
                {item.label}
              </span>
              {item.done ? (
                <span className="shrink-0 text-caption text-[var(--color-text-secondary)]">تم</span>
              ) : (
                <ChevronLeft
                  className="h-4 w-4 shrink-0 text-[var(--color-text-secondary)]"
                  aria-hidden="true"
                />
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
