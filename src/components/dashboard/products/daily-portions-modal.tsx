'use client';

import { useState } from 'react';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { toast } from 'sonner';
import {
  dailyPortionValue,
  dailyPortionsErrorMessage,
  validateDailyPortions,
} from '@/lib/daily-portions';
import { revalidateMenuCache } from '@/lib/products-utils';
import type { Product } from '@/lib/types';

/**
 * «كميات اليوم» — the morning count for daily-stock products (الشعيرية / البسبوسة).
 *
 * The number staff type is «what is left TODAY». A daily product not counted
 * today reads sold out everywhere (menu, POS, card) until this sheet saves:
 * one `set_daily_portions` call stamps the business day onto every row.
 */
export function DailyPortionsModal({
  projectId,
  businessDate,
  products,
  onClose,
  onSaved,
}: {
  projectId: string;
  /** The shop's trading day (Asia/Bahrain, day_end_hour applied). */
  businessDate: string;
  /** Daily-stock products only. */
  products: Product[];
  onClose: () => void;
  /** (items) → the parent writes the new stock/stock_day into its list. */
  onSaved: (items: { product_id: string; quantity: number }[]) => void;
}) {
  const [rows, setRows] = useState<Record<string, string>>(() =>
    Object.fromEntries(products.map((p) => [p.id, dailyPortionValue(p, businessDate)]))
  );
  const [loading, setLoading] = useState(false);

  async function save() {
    const items = products.map((p) => ({ product_id: p.id, quantity: rows[p.id] ?? '' }));
    const check = validateDailyPortions(items);
    if (!check.ok) {
      toast.error(check.message);
      return;
    }
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.rpc('set_daily_portions', {
      p_project_id: projectId,
      p_items: check.items,
    });
    setLoading(false);
    if (error) {
      toast.error(dailyPortionsErrorMessage(error));
      return;
    }
    onSaved(check.items);
    toast.success('حُفظت كميات اليوم');
    revalidateMenuCache(projectId);
    onClose();
  }

  return (
    <Modal title="كميات اليوم" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <p className="text-caption text-[var(--color-text-secondary)]">
          اكتب المتبقي من كل صنف اليوم. الصنف غير المُسجَّل اليوم يظهر «نفد» للعملاء حتى تسجّله.
        </p>
        <ul className="space-y-2">
          {products.map((p) => {
            const counted = p.stock_day === businessDate;
            return (
              <li
                key={p.id}
                className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] px-3 py-2"
              >
                <div className="min-w-0">
                  <label htmlFor={`daily-${p.id}`} className="block truncate text-sm font-bold">
                    {p.name}
                  </label>
                  <p
                    className={`text-caption ${
                      counted ? 'text-[var(--color-success)]' : 'text-[var(--color-text-secondary)]'
                    }`}
                  >
                    {counted ? 'مُسجَّل اليوم' : 'لم يُسجَّل اليوم — يظهر نفد'}
                  </p>
                </div>
                <input
                  id={`daily-${p.id}`}
                  className="input w-24 text-center text-h2 font-bold tabular-nums"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max="9999"
                  step="1"
                  dir="ltr"
                  placeholder="0"
                  value={rows[p.id] ?? ''}
                  onChange={(e) => setRows((prev) => ({ ...prev, [p.id]: e.target.value }))}
                />
              </li>
            );
          })}
        </ul>
        <div className="flex gap-2">
          <Button type="submit" block disabled={loading}>
            {loading ? 'جاري الحفظ…' : 'حفظ كميات اليوم'}
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            إلغاء
          </Button>
        </div>
      </form>
    </Modal>
  );
}
