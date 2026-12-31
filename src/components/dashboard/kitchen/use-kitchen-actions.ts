'use client';

// FIX-C-003: Kitchen ticket actions — extracted verbatim from
// kitchen-client.tsx (audit item 2.4, pure move — no behavior change).
// All status changes go through the transactional advance_order_status RPC
// with the screen's expected state (KDS state-transition rule).

import { Dispatch, SetStateAction, useCallback, useRef } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { OrderItemStatus, OrderStatus } from '@/lib/types';
import type { OrderRow } from '@/lib/kitchen-tickets';
import { toast } from 'sonner';

export function useKitchenActions({
  orders,
  setOrders,
  fullRefresh,
}: {
  orders: OrderRow[];
  setOrders: Dispatch<SetStateAction<OrderRow[]>>;
  fullRefresh: () => Promise<void>;
}) {
  // A double tap during the RPC round-trip sends the same p_expected_status
  // twice; the second call is rejected as STALE_STATUS and fires a false
  // «تم تحديث حالة هذا الطلب من جهاز آخر». Gate per action while in flight.
  // One entry per ORDER in flight. It used to be a single boolean, so during a
  // rush a tap on ticket #9 was silently discarded while ticket #12's RPC ran —
  // the board and the DB stayed on the old stage and nothing said why.
  const busyRef = useRef<Set<string>>(new Set());

  // Advance a WHOLE order: every line → toItem, order → toOrder status.
  // Uses the transactional advance_order_status RPC — status-checked
  // (a stale screen can't revive a cancelled order) and atomic
  // (order + items advance together; no stuck-items window).
  const advanceOrder = useCallback(
    async (orderId: string, toItem: OrderItemStatus, toOrder: OrderStatus) => {
      const supabase = createClient();
      // Expected state = what THIS screen believes is current. If the DB has
      // moved on (cancelled/advanced elsewhere), the RPC rejects it.
      const current = orders.find((o) => o.id === orderId)?.status;
      if (!current) return; // not on the board anymore
      if (busyRef.current.has(orderId)) return;
      busyRef.current.add(orderId);
      try {
        const { data, error } = await supabase.rpc('advance_order_status', {
          p_order_id: orderId,
          p_expected_status: current,
          p_new_status: toOrder,
        });
        if (error) {
          if (error.message.includes('STALE_STATUS')) {
            toast.error('تم تحديث حالة هذا الطلب من جهاز آخر', {
              description: 'جارٍ تحديث الشاشة…',
            });
            await fullRefresh();
          } else {
            toast.error('فشل تحديث حالة الطلب');
          }
          return;
        }
        if (!data) return;

        if (toOrder === 'ready') {
          // Fire-and-forget: the transition already committed, and the customer's
          // phone is the only thing left to inform. A failed ping must never put
          // an error on the kitchen board — the open status page still polls and
          // rings on its own; only the closed-phone case loses the alert.
          void fetch('/api/staff/order-ready', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ orderId }),
            keepalive: true,
          }).catch(() => {});
        }

        setOrders((prev) =>
          prev.map((o) =>
            o.id === orderId
              ? {
                  ...o,
                  status: toOrder,
                  order_items: (o.order_items ?? []).map((it) => ({ ...it, status: toItem })),
                }
              : o
          )
        );
      } catch {
        // A dropped connection used to become an unhandled rejection: no toast,
        // no refresh, and the ticket looked stuck on the old stage while the
        // cook kept tapping. Say it, then re-read the board.
        toast.error('تعذّر تحديث الطلب — تحقّق من الاتصال', {
          description: 'جرّب مرة ثانية',
        });
        await fullRefresh();
      } finally {
        busyRef.current.delete(orderId);
      }
    },
    // setOrders: React guarantees the useState setter's identity is stable —
    // listing it satisfies exhaustive-deps with zero behavioral change.
    [orders, setOrders, fullRefresh]
  );

  // Deliver — order leaves the kitchen board. Status-checked via RPC:
  // only advances from 'ready', so a stale screen can't deliver a cancelled order.
  const deliverOrder = useCallback(
    async (orderId: string) => {
      const supabase = createClient();
      const current = orders.find((o) => o.id === orderId)?.status;
      if (!current) return;
      if (busyRef.current.has(orderId)) return;
      busyRef.current.add(orderId);
      try {
        const { error } = await supabase.rpc('advance_order_status', {
          p_order_id: orderId,
          p_expected_status: current,
          p_new_status: 'delivered',
        });
        if (error) {
          if (error.message.includes('STALE_STATUS')) {
            toast.error('تم تحديث حالة هذا الطلب من جهاز آخر', {
              description: 'جارٍ تحديث الشاشة…',
            });
            await fullRefresh();
          } else {
            toast.error('فشل التحديث');
          }
          return;
        }
        setOrders((prev) => prev.filter((o) => o.id !== orderId));
      } catch {
        toast.error('تعذّر تسليم الطلب — تحقّق من الاتصال', {
          description: 'جرّب مرة ثانية',
        });
        await fullRefresh();
      } finally {
        busyRef.current.delete(orderId);
      }
    },
    [orders, setOrders, fullRefresh]
  );

  // Hand-over of سفري/سيارة orders: record the money FIRST (mark_order_paid —
  // paid_at, payment_method, ledger row), then deliver. A failed payment write
  // leaves the order on the board so the cook does not hand it over unpaid.
  const payAndDeliver = useCallback(
    async (orderId: string, method: 'cash' | 'benefitpay') => {
      if (busyRef.current.has(orderId)) return;
      busyRef.current.add(orderId);
      try {
        const supabase = createClient();
        const { error } = await supabase.rpc('mark_order_paid', {
          p_order_id: orderId,
          p_payment_method: method,
        });
        if (error) {
          toast.error('ما قدرنا نسجّل الدفع — الطلب ما تسلّم', { description: 'جرّب مرة ثانية' });
          await fullRefresh();
          return;
        }
      } catch {
        toast.error('تعذّر تسجيل الدفع — تحقّق من الاتصال');
        await fullRefresh();
        return;
      } finally {
        busyRef.current.delete(orderId);
      }
      await deliverOrder(orderId);
    },
    [deliverOrder, fullRefresh]
  );

  // Start EVERY pending order in one tap (fast-service flow).
  // Per-order RPC calls so a stale/cancelled order can't fail the whole
  // batch — failures are collected and surfaced, the rest still advance.
  const startAll = useCallback(async () => {
    const pendingOrders = orders.filter((o) => o.status === 'pending');
    if (!pendingOrders.length) return;
    const supabase = createClient();
    const results = await Promise.all(
      pendingOrders.map(async (o) => {
        // Per-order catch: one thrown fetch used to reject the whole Promise.all
        // and discard every other result, so no order advanced and no error said why.
        try {
          const { data, error } = await supabase.rpc('advance_order_status', {
            p_order_id: o.id,
            p_expected_status: 'pending',
            p_new_status: 'preparing',
          });
          return { orderId: o.id, orderNumber: o.order_number, data, error };
        } catch (err) {
          return {
            orderId: o.id,
            orderNumber: o.order_number,
            data: null,
            error: err instanceof Error ? err : new Error('network'),
          };
        }
      })
    );
    const failed = results.filter((r) => r.error);
    const staleCount = failed.filter((r) => r.error?.message.includes('STALE_STATUS')).length;
    const otherCount = failed.length - staleCount;
    if (staleCount > 0) {
      toast.error(`تغيّرت حالة ${staleCount} من الطلبات على جهاز آخر`, {
        description: 'لم يتم تشغيلها — جارٍ تحديث الشاشة…',
      });
    }
    if (otherCount > 0) {
      toast.error(`فشل تشغيل ${otherCount} من الطلبات`);
    }
    if (failed.length > 0) {
      await fullRefresh();
    } else {
      // Update the orders the RPC actually advanced, by id — not "everything that is pending
      // now". A ticket that arrived while the batch was in flight is still pending in the
      // database; matching on status painted it preparing on this screen and the kitchen never
      // saw it again (audit 2026-12-27).
      const advanced = new Set(results.filter((r) => !r.error).map((r) => r.orderId));
      setOrders((prev) =>
        prev.map((o) =>
          advanced.has(o.id)
            ? {
                ...o,
                status: 'preparing',
                order_items: (o.order_items ?? []).map((it) => ({ ...it, status: 'preparing' })),
              }
            : o
        )
      );
    }
  }, [orders, setOrders, fullRefresh]);

  /**
   * Mark every PREPARING ticket ready in one tap. Mirrors startAll, plus the
   * customer's «جاهز» push per order — the single-ticket path sends it, and a
   * bulk action must not be the one that leaves phones silent.
   */
  const readyAll = useCallback(async () => {
    const preparingOrders = orders.filter((o) => o.status === 'preparing');
    if (!preparingOrders.length) return;
    const supabase = createClient();
    const results = await Promise.all(
      preparingOrders.map(async (o) => {
        try {
          const { data, error } = await supabase.rpc('advance_order_status', {
            p_order_id: o.id,
            p_expected_status: 'preparing',
            p_new_status: 'ready',
          });
          if (!error) {
            void fetch('/api/staff/order-ready', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ orderId: o.id }),
              keepalive: true,
            }).catch(() => {});
          }
          return { orderId: o.id, orderNumber: o.order_number, data, error };
        } catch (err) {
          return {
            orderId: o.id,
            orderNumber: o.order_number,
            data: null,
            error: err instanceof Error ? err : new Error('network'),
          };
        }
      })
    );
    const failed = results.filter((r) => r.error);
    const staleCount = failed.filter((r) => r.error?.message.includes('STALE_STATUS')).length;
    const otherCount = failed.length - staleCount;
    if (staleCount > 0) {
      toast.error(`تغيّرت حالة ${staleCount} من الطلبات على جهاز آخر`, {
        description: 'لم يتم تجهيزها — جارٍ تحديث الشاشة…',
      });
    }
    if (otherCount > 0) {
      toast.error(`فشل تجهيز ${otherCount} من الطلبات`);
    }
    if (failed.length > 0) {
      await fullRefresh();
    } else {
      // Same rule as startAll: only the tickets this batch moved.
      const advanced = new Set(results.filter((r) => !r.error).map((r) => r.orderId));
      setOrders((prev) =>
        prev.map((o) =>
          advanced.has(o.id)
            ? {
                ...o,
                status: 'ready',
                order_items: (o.order_items ?? []).map((it) => ({ ...it, status: 'ready' })),
              }
            : o
        )
      );
    }
  }, [orders, setOrders, fullRefresh]);

  return { advanceOrder, deliverOrder, payAndDeliver, startAll, readyAll };
}
