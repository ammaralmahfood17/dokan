'use client';

import { DateField } from '@/components/ui/date-field';
import { FilterChip } from '@/components/ui/filter-chip';
import { SearchInput } from '@/components/ui/search-input';
import { shiftDateKey, toDateKey, type SortKey } from '@/lib/order-filters';

/**
 * The orders page's controls: day navigation, instant search, sort. Extracted
 * verbatim from `orders-client.tsx` (architecture review 2026-10-13, wave 4) —
 * markup only, no behaviour of its own.
 *
 * v2.0: the date is a `DateField` (DD/MM/YYYY, no native MM/DD) and اليوم/أمس
 * are `FilterChip`s that know which one is active — «أمس» used to be a button
 * with no selected state at all. The native control still cannot reach the
 * future; the guard is in the handler because `max` is only a hint.
 */
export function OrdersToolbar({
  dateKey,
  onSelectDate,
  onSelectDayOffset,
  query,
  onQueryChange,
  sortBy,
  onSortChange,
}: {
  dateKey: string;
  onSelectDate: (key: string) => void;
  onSelectDayOffset: (offsetDays: number) => void;
  query: string;
  onQueryChange: (value: string) => void;
  sortBy: SortKey;
  onSortChange: (value: SortKey) => void;
}) {
  const todayKey = toDateKey(new Date());
  const yesterdayKey = shiftDateKey(todayKey, -1);

  return (
    <div className="mb-4 space-y-3">
      {/* Day — اليوم/أمس + تقويم (لا مستقبل) */}
      <div className="flex flex-wrap items-center gap-2">
        <DateField
          value={dateKey}
          label="اختيار تاريخ الطلبات"
          onChange={(value) => {
            if (value && value <= todayKey) onSelectDate(value);
          }}
        />
        <FilterChip selected={dateKey === todayKey} onClick={() => onSelectDayOffset(0)}>
          اليوم
        </FilterChip>
        <FilterChip selected={dateKey === yesterdayKey} onClick={() => onSelectDayOffset(-1)}>
          أمس
        </FilterChip>
      </div>

      {/* بحث فوري + فرز — سطر واحد على كل المقاسات؛ تسمية «ترتيب» تظهر من sm فقط */}
      <div className="flex items-center gap-2">
        <SearchInput
          className="min-w-0 flex-1"
          value={query}
          onChange={onQueryChange}
          placeholder="رقم الطلب أو المنتج"
        />
        <label className="flex shrink-0 items-center gap-2">
          <span className="hidden whitespace-nowrap text-small text-[var(--color-text-secondary)] sm:inline">
            ترتيب
          </span>
          <select
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value as SortKey)}
            aria-label="ترتيب الطلبات"
            className="input h-12 w-[8.75rem] font-semibold sm:w-44"
          >
            <option value="newest">الأحدث أولًا</option>
            <option value="oldest">الأقدم أولًا</option>
            <option value="amount">الأعلى مبلغًا</option>
          </select>
        </label>
      </div>
    </div>
  );
}
