'use client';

import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Sheet } from './sheet';
import { Money } from '@/components/ui/money';
import { ORDER_STATUS_LABELS, type MyOrder, type MyOrderItem } from '@/lib/types';

const WHEN = new Intl.DateTimeFormat('ar-BH-u-nu-latn', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Bahrain',
});

/**
 * «طلباتي» — this device's last ten orders, from the guest id it minted on the
 * first checkout. Reorder is a rebuild from the CURRENT menu (reorderLines),
 * so a removed product or a repriced option cannot be silently re-sold.
 */
export function MyOrdersSheet({
  projectSlug,
  guestId,
  currency,
  onReorder,
  onClose,
}: {
  projectSlug: string;
  guestId: string;
  currency: string;
  onReorder: (items: MyOrderItem[]) => void;
  onClose: () => void;
}) {
  const [orders, setOrders] = useState<MyOrder[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    fetch(
      `/api/public/my-orders?projectSlug=${encodeURIComponent(projectSlug)}&guestId=${encodeURIComponent(guestId)}`,
      { cache: 'no-store' }
    )
      .then(async (res) => {
        if (!alive) return;
        if (!res.ok) {
          setFailed(true);
          return;
        }
        const data = (await res.json()) as { orders?: MyOrder[] };
        if (!alive) return;
        setOrders(data.orders ?? []);
        setFailed(false);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [projectSlug, guestId, reloadKey]);

  return (
    <Sheet title="طلباتي" onClose={onClose}>
      <div className="space-y-2 pb-2">
        {failed ? (
          <div className="py-6 text-center">
            <p className="text-small text-[var(--color-text-secondary)]">ما قدرنا نحمّل طلباتك</p>
            <button
              type="button"
              onClick={() => {
                setFailed(false);
                setOrders(null);
                setReloadKey((k) => k + 1);
              }}
              className="mt-3 inline-flex min-h-11 items-center rounded-[var(--radius-md)] border border-[var(--color-border-strong)] px-4 text-small font-semibold"
            >
              إعادة المحاولة
            </button>
          </div>
        ) : orders === null ? (
          <p className="py-6 text-center text-small text-[var(--color-text-secondary)]">
            جاري التحميل…
          </p>
        ) : orders.length === 0 ? (
          <p className="py-6 text-center text-small text-[var(--color-text-secondary)]">
            ما عندك طلبات على هذا الجهاز بعد — أول طلب يطلع هنا.
          </p>
        ) : (
          orders.map((order) => (
            <div
              key={order.id}
              className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-small font-bold">
                  طلب #{order.order_number}
                </p>
                <span className="text-caption font-semibold text-[var(--color-text-secondary)]">
                  {ORDER_STATUS_LABELS[order.status]}
                </span>
              </div>
              <p className="mt-1 text-caption text-[var(--color-text-secondary)]">
                {WHEN.format(new Date(order.created_at))} · {order.order_items.length} صنف
              </p>
              <div className="mt-2 flex items-center justify-between gap-2">
                <Money
                  amount={Number(order.total_amount)}
                  currency={currency}
                  className="text-small font-bold"
                />
                <button
                  type="button"
                  onClick={() => onReorder(order.order_items)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--color-border-strong)] px-3 text-caption font-bold hover:bg-[var(--color-hover)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  أعد الطلب
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </Sheet>
  );
}
