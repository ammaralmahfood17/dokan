'use client';

import { Money, Num } from '@/components/ui/money';

/**
 * The sticky cart bar («{count} · الإجمالي · إتمام الطلب»), v2.0 §5.
 *
 * The bar sets --dk-bottom-offset so the update banner and any other bottom
 * affordance clear it, and the page reserves its height (pb-32) so the last
 * product row is never covered (N4).
 */
export function MenuCartBar({
  itemCount,
  total,
  currency,
  orderingEnabled,
  onOpen,
}: {
  itemCount: number;
  total: number;
  currency: string;
  orderingEnabled: boolean;
  onOpen: () => void;
}) {
  return (
    <div
      className="fixed inset-x-0 bottom-0 z-[var(--z-sticky)] p-3 pb-safe-bottom"
      style={{ ['--dk-bottom-offset' as string]: '84px' }}
    >
      <div className="menu-shell">
        <button
          type="button"
          onClick={onOpen}
          className="flex w-full items-center justify-between gap-3 rounded-[var(--radius-lg)] bg-[var(--color-primary)] px-4 shadow-[var(--shadow-float)] py-3 text-white transition-transform active:scale-[0.99]"
        >
          <span className="flex items-center gap-2.5">
            <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-white/15 px-1.5 text-caption font-bold">
              <Num>{itemCount}</Num>
            </span>
            <span className="text-small font-semibold text-white/80">السلة</span>
          </span>
          <span className="flex items-center gap-3">
            <Money amount={total} currency={currency} className="text-small font-bold text-white" />
            <span className="rounded-[var(--radius-md)] bg-white px-4 py-2.5 text-small font-bold text-[var(--color-primary)]">
              {orderingEnabled ? 'إتمام الطلب' : 'مسح الرمز'}
            </span>
          </span>
        </button>
      </div>
    </div>
  );
}
