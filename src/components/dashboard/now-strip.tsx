import Link from 'next/link';
import { ORDER_STATUS_LABELS } from '@/lib/types';

/**
 * «ما يحتاج انتباهك الآن» — the dashboard's first question, answered before any chart.
 *
 * WHY THIS EXISTS: the home screen opened with four KPI numbers (revenue, orders, tables) which are
 * HISTORY — a merchant standing at the counter at 19:00 needs to know what is waiting for him this
 * minute: new tickets to accept, orders the kitchen is working, food ready to carry out. The numbers
 * did not say any of that, and the two screens that do (الطلبات / شاشة المطبخ) were a sidebar click
 * away with no hint that they needed attention.
 *
 * Each tile is ONE link with the count, what it means, and the verb — the whole tile is the tap
 * target (a small «افتح» link inside a card is the shape that fails on a tablet mid-rush). Urgency
 * order is fixed: food that is ready comes first (it is going cold), then new tickets, then the
 * kitchen's queue.
 *
 * Everything here comes from data the page already fetched — no extra query. The dashboard's own
 * comment records why that matters: each added round-trip is ~150ms on the critical path.
 *
 * History: this landed in 6fafae8 (2026-10-15) and was lost when the tree was rewound to the 14 Oct
 * build; restored 2026-12-20.
 */
type Tone = 'ready' | 'new' | 'kitchen';

function toneClasses(tone: Tone) {
  switch (tone) {
    case 'ready':
      return {
        chip: 'bg-[var(--color-success-tint)] text-[var(--color-success)]',
        ring: 'hover:border-[var(--color-success)]',
      };
    default:
      return {
        chip: 'bg-[var(--color-primary-tint)] text-[var(--color-primary)]',
        ring: 'hover:border-[var(--color-primary)]',
      };
  }
}

export function NowStrip({
  pending,
  preparing,
  ready,
  unpaid = 0,
}: {
  pending: number;
  preparing: number;
  ready: number;
  /** Consumption orders not paid yet (same rule as /dashboard/unpaid). */
  unpaid?: number;
}) {
  const items: {
    key: string;
    tone: Tone;
    count: number;
    label: string;
    hint: string;
    cta: string;
    href: string;
  }[] = [];

  if (ready > 0) {
    items.push({
      key: 'ready',
      tone: 'ready',
      count: ready,
      label: ORDER_STATUS_LABELS.ready,
      hint: 'خرجت من المطبخ — قد تبرد',
      cta: 'افتح الطلبات',
      href: '/dashboard/orders',
    });
  }
  if (pending > 0) {
    items.push({
      key: 'pending',
      tone: 'new',
      count: pending,
      label: ORDER_STATUS_LABELS.pending,
      hint: 'لم تُقبل بعد — راجعها وابدأ التحضير',
      cta: 'راجع الجديد',
      href: '/dashboard/orders',
    });
  }
  if (preparing > 0) {
    items.push({
      key: 'preparing',
      tone: 'kitchen',
      count: preparing,
      label: ORDER_STATUS_LABELS.preparing,
      hint: 'شاشة المطبخ تتابعها لحظياً',
      cta: 'افتح المطبخ',
      href: '/dashboard/kitchen',
    });
  }

  if (unpaid > 0) {
    items.push({
      key: 'unpaid',
      tone: 'new',
      count: unpaid,
      label: 'غير محصّلة',
      hint: 'طلبات بدون دفع — تابعها في المستحقات',
      cta: 'افتح المستحقات',
      href: '/dashboard/unpaid',
    });
  }

  if (items.length === 0) {
    // A calm truth instead of three zeroes: an empty screen that says nothing reads as broken data.
    return (
      <section
        aria-label="ما يحتاج انتباهك الآن"
        className="card card-body mb-8 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="min-w-0">
          <p className="text-sm font-bold">ما فيه طلبات مفتوحة الآن</p>
          <p className="mt-0.5 text-caption text-[var(--color-text-secondary)]">
            كل الطلبات مسلَّمة. مبيعات اليوم في البطاقات بالأسفل.
          </p>
        </div>
        <Link href="/dashboard/orders" className="btn btn-ghost btn-sm shrink-0">
          كل الطلبات
        </Link>
      </section>
    );
  }

  return (
    <section aria-label="ما يحتاج انتباهك الآن" className="mb-6 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
      {items.map((item) => {
        const tone = toneClasses(item.tone);
        return (
          <Link
            key={item.key}
            href={item.href}
            className={`card flex flex-col justify-between gap-2 p-3 transition-colors sm:p-4 lg:p-5 ${tone.ring}`}
          >
            {/* The count and the verb share a line while they fit; the verb is sized by its own
                text (`w-fit`) with real padding, and wraps to its own line inside the tile rather
                than being squeezed or clipped — a 4-digit count next to «افتح المستحقات» does not
                fit 320px otherwise (measured 2026-12-22). */}
            <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1.5">
              <p className="font-display text-h2 font-bold leading-none tabular-nums">{item.count}</p>
              <span
                className={`w-fit max-w-full shrink-0 whitespace-nowrap rounded-[var(--radius-md)] px-3 py-1.5 text-caption font-bold leading-5 ${tone.chip}`}
              >
                {item.cta}
              </span>
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold">{item.label}</p>
              <p className="mt-0.5 hidden text-caption text-[var(--color-text-secondary)] sm:block">
                {item.hint}
              </p>
            </div>
          </Link>
        );
      })}
    </section>
  );
}