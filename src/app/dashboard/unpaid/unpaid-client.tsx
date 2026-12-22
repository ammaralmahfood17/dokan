'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, HandCoins, ReceiptText } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { formatMoney } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import type { DebtGroup, UnpaidOrder } from '@/lib/unpaid-debts';

const DAY = new Intl.DateTimeFormat('ar-BH-u-nu-latn', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Bahrain',
});

type CollectTarget = { label: string; total: number; orders: UnpaidOrder[] };

/**
 * The receivables screen. A debt is a property of the ORDER, not the session:
 * closing a table leaves these rows untouched, which is exactly why they need
 * a place of their own.
 */
export function UnpaidClient({ groups, currency }: { groups: DebtGroup[]; currency: string }) {
  const router = useRouter();
  const [target, setTarget] = useState<CollectTarget | null>(null);
  const [busy, setBusy] = useState(false);

  const outstanding = groups.reduce((sum, g) => sum + g.total, 0);
  const oldest = groups[0]?.oldestAt ?? null;

  async function collect(method: 'cash' | 'benefitpay') {
    if (!target) return;
    setBusy(true);
    const supabase = createClient();
    let paid = 0;
    let failed = 0;

    // Sequential on purpose: a burst of RPCs from one tap is what the rate
    // limiter and the audit log see as an attack, and the list is small.
    for (const order of target.orders) {
      const { error } = await supabase.rpc('mark_order_paid', {
        p_order_id: order.id,
        p_payment_method: method,
      });
      if (error) failed += 1;
      else paid += 1;
    }

    setBusy(false);
    setTarget(null);

    if (failed > 0) {
      toast.error(`تحصّل ${paid} وفشل ${failed} — حدّث الصفحة وحاول مرة ثانية`);
    } else {
      toast.success(`تم تحصيل ${formatMoney(target.total, currency)}`);
    }
    router.refresh();
  }

  return (
    <div className="page">
      <div className="page-header flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1>المستحقات</h1>
          <p className="text-small text-[var(--color-text-secondary)]">
            كل من طلب وما دفع — تظل هنا حتى لو سكّرت الطاولة أو انتهى اليوم.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        <div className="col-span-2 rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3 sm:col-span-1 sm:p-4">
          <p className="text-caption leading-snug text-[var(--color-text-secondary)]">إجمالي غير المدفوع</p>
          <p className="mt-1 font-display text-small font-bold tabular-nums [overflow-wrap:anywhere] sm:text-h2">{formatMoney(outstanding, currency)}</p>
        </div>
        <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3 sm:p-4">
          <p className="text-caption leading-snug text-[var(--color-text-secondary)]">عدد الزبائن</p>
          <p className="mt-1 font-display text-h3 font-bold tabular-nums sm:text-h2">{groups.length}</p>
        </div>
        <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3 sm:p-4">
          <p className="text-caption leading-snug text-[var(--color-text-secondary)]">أقدم مستحق</p>
          <p className="mt-1 text-h3 font-bold sm:text-h2">{oldest ? DAY.format(new Date(oldest)) : '—'}</p>
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="mt-6 rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-10 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-[var(--color-success)]" aria-hidden="true" />
          <p className="mt-3 text-body font-bold">ما في مبالغ غير مدفوعة</p>
          <p className="mt-1 text-small text-[var(--color-text-secondary)]">
            كل الطلبات محصّلة — أول طلب غير مدفوع يظهر هنا.
          </p>
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {groups.map((group, index) => (
            <li
              key={group.key}
              className="ticket-edge rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)]"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="text-body font-bold">{group.label}</p>
                  <p className="mt-0.5 text-caption text-[var(--color-text-secondary)]">
                    {group.orders.length === 1 ? 'طلب واحد' : `${group.orders.length} طلبات`}
                    {group.tables.length > 0 ? ` · طاولة ${group.tables.join('، ')}` : ' · سفري'}
                    {' · '}منذ {DAY.format(new Date(group.oldestAt))}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <p className="text-body font-bold tabular-nums">
                    {formatMoney(group.total, currency)}
                  </p>
                  {/* Board rule «زر رمّاني واحد لكل شاشة»: only the oldest debt
                      (groups are sorted oldest-first) carries the filled action; the
                      rest stay secondary. */}
                  <Button
                    size="sm"
                    variant={index === 0 ? 'primary' : 'secondary'}
                    onClick={() =>
                      setTarget({ label: group.label, total: group.total, orders: group.orders })
                    }
                  >
                    <HandCoins className="h-4 w-4" aria-hidden="true" />
                    تحصيل
                  </Button>
                </div>
              </div>

              <details className="border-t border-[var(--color-border)]">
                <summary className="flex min-h-12 cursor-pointer list-none items-center gap-1.5 px-4 text-caption font-semibold text-[var(--color-accent)]">
                  <ReceiptText className="h-3.5 w-3.5" aria-hidden="true" />
                  تفاصيل الطلبات
                </summary>
                <ul className="px-4 pb-3">
                  {group.orders.map((order) => (
                    <li
                      key={order.id}
                      className="flex items-center justify-between gap-3 border-t border-[var(--color-border)] py-2 text-small"
                    >
                      <span>
                        طلب #{order.order_number}
                        {order.tables ? ` · طاولة ${order.tables.number}` : ' · سفري'}
                        <span className="text-caption text-[var(--color-text-secondary)]">
                          {' · '}
                          {DAY.format(new Date(order.created_at))}
                        </span>
                      </span>
                      <span className="flex items-center gap-3">
                        <span className="tabular-nums">{formatMoney(Number(order.total_amount), currency)}</span>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            setTarget({
                              label: `${group.label} — طلب #${order.order_number}`,
                              total: Number(order.total_amount),
                              orders: [order],
                            })
                          }
                        >
                          تحصيل
                        </Button>
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      )}

      {target ? (
        <Modal title={`تحصيل — ${target.label}`} onClose={() => (busy ? null : setTarget(null))}>
          <p className="text-small text-[var(--color-text-secondary)]">المبلغ المستحق</p>
          <p className="mt-1 font-display text-h1 font-bold tabular-nums">{formatMoney(target.total, currency)}</p>
          <p className="mt-4 text-small font-semibold">كيف دفع الزبون؟</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button disabled={busy} onClick={() => void collect('cash')}>
              نقدي
            </Button>
            <Button disabled={busy} variant="secondary" onClick={() => void collect('benefitpay')}>
              بنفت باي
            </Button>
          </div>
          <Button
            block
            variant="ghost"
            className="mt-3"
            disabled={busy}
            onClick={() => setTarget(null)}
          >
            تراجع
          </Button>
        </Modal>
      ) : null}
    </div>
  );
}