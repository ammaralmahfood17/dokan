'use client';

import { FILTERS } from '@/lib/order-filters';
import type { StatusCounts } from '@/lib/order-stats';
import type { OrderStatus } from '@/lib/types';
import { FilterChip } from '@/components/ui/filter-chip';

/**
 * The status chips, each carrying a live count from the FULL-DAY read (not from
 * the loaded page — see use-orders-feed).
 *
 * v2.0 (N10): one row that scrolls sideways instead of wrapping into a second
 * line with two orphan chips. The edges are masked so the row reads as
 * scrollable rather than clipped — the mask paints nothing, it only hides the
 * cut edge.
 */
export function OrdersFilterChips({
  filter,
  counts,
  onFilterChange,
}: {
  filter: OrderStatus | 'all';
  counts: StatusCounts;
  onFilterChange: (value: OrderStatus | 'all') => void;
}) {
  return (
    <div
      className="-mx-1 mb-4 flex gap-2 overflow-x-auto px-1 pb-1"
      style={{
        scrollbarWidth: 'none',
        maskImage:
          'linear-gradient(to right, transparent, black 12px, black calc(100% - 12px), transparent)',
        WebkitMaskImage:
          'linear-gradient(to right, transparent, black 12px, black calc(100% - 12px), transparent)',
      }}
    >
      {FILTERS.map((f) => (
        <FilterChip
          key={f.value}
          selected={filter === f.value}
          onClick={() => onFilterChange(f.value)}
          count={counts[f.value]}
        >
          {f.label}
        </FilterChip>
      ))}
    </div>
  );
}
