'use client';

// Phase 2 — the kitchen board's own record: prep rounds, per-dish ticks, voids.
//
// The order card still shows the stage (جديد / تحضير / جاهز) and the existing
// actions still advance it. What is NEW here is that each dish has its own state on
// a ticket, with its own clock, and that a dish added after the first fire opens a
// SECOND round instead of quietly rewriting the first. Nothing in this hook writes
// tables directly: every mutation is a SECURITY DEFINER RPC that checks membership,
// so the log cannot be rewritten from a browser console.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { usePostgresSubscription } from '@/lib/realtime/use-postgres-subscription';
import { toast } from 'sonner';

export type TicketItemState = 'queued' | 'done' | 'void';

export type KitchenTicketItem = {
  id: string;
  ticket_id: string;
  order_item_id: string | null;
  name: string;
  quantity: number;
  addons: { name?: string; price?: number }[] | null;
  notes: string | null;
  state: TicketItemState;
  done_at: string | null;
  voided_at: string | null;
  void_reason: string | null;
};

export type KitchenTicket = {
  id: string;
  order_id: string;
  round: number;
  status: 'open' | 'served' | 'cancelled';
  fired_at: string;
  served_at: string | null;
  note: string | null;
  /** Phase 2b — which station cooks this round. NULL = the single board. */
  station_id: string | null;
};

export type TicketWithItems = KitchenTicket & { items: KitchenTicketItem[] };

export const VOID_REASONS = ['الزبون غيّر رأيه', 'نقص مكوّن', 'خطأ إدخال'] as const;

export function useKitchenRounds({
  projectId,
  initialTickets,
}: {
  projectId: string;
  initialTickets: TicketWithItems[];
}) {
  const [tickets, setTickets] = useState<TicketWithItems[]>(initialTickets);
  const busy = useRef<Set<string>>(new Set());

  const byOrder = useMemo(() => {
    const m = new Map<string, TicketWithItems[]>();
    for (const t of tickets) {
      const arr = m.get(t.order_id) ?? [];
      arr.push(t);
      m.set(t.order_id, arr);
    }
    for (const arr of m.values()) arr.sort((a, b) => a.round - b.round);
    return m;
  }, [tickets]);

  const load = useCallback(async () => {
    const supabase = createClient();
    // The station column arrives with the phase-2b migration, which is applied by the
    // database applier AFTER this bundle is live. Asking for a column PostgREST does not
    // know fails the WHOLE select, which would blank the board for the length of that
    // window — so: ask for it, and fall back to the pre-2b shape on error.
    const WIDE = 'id, order_id, round, status, fired_at, served_at, note, station_id';
    const NARROW = 'id, order_id, round, status, fired_at, served_at, note';
    const fetchRows = (columns: string) =>
      supabase
        .from('kitchen_tickets')
        .select(columns)
        .eq('project_id', projectId)
        .neq('status', 'cancelled')
        .order('fired_at', { ascending: true });

    let { data: raw, error } = await fetchRows(WIDE);
    if (error) ({ data: raw } = await fetchRows(NARROW));
    const rows = (raw ?? []) as unknown as KitchenTicket[];
    const ids = (rows ?? []).map((r) => r.id);
    if (ids.length === 0) {
      setTickets([]);
      return;
    }
    const { data: items } = await supabase
      .from('kitchen_ticket_items')
      .select('id, ticket_id, order_item_id, name, quantity, addons, notes, state, done_at, voided_at, void_reason')
      .in('ticket_id', ids);
    const grouped = new Map<string, KitchenTicketItem[]>();
    for (const it of (items ?? []) as KitchenTicketItem[]) {
      const arr = grouped.get(it.ticket_id) ?? [];
      arr.push(it);
      grouped.set(it.ticket_id, arr);
    }
    setTickets(
      rows.map((r) => ({ ...r, station_id: r.station_id ?? null, items: grouped.get(r.id) ?? [] }))
    );
  }, [projectId]);

  // Realtime: a second cook's tick must land here without a refresh. Both tables are
  // subscribed; the payload is ignored and the board re-reads, because a ticket and
  // its lines change together and a partial patch would show a dish twice.
  //
  // Audit 2026-12-27 §6: this used to open its own channel on mount. With cookie-based SSR
  // auth the session token reaches the socket asynchronously, so the subscription was
  // authorized as `anon`, RLS matched nothing, and the board sat there reporting SUBSCRIBED
  // while receiving no events — measured at 27s to show a new order, i.e. the fallback poll.
  // The shared hook resolves the session, pushes the token with realtime.setAuth, and only
  // then opens the channel (and rebuilds it on a token refresh).
  usePostgresSubscription(
    `kitchen-rounds-${projectId}`,
    [
      { table: 'kitchen_tickets', filter: `project_id=eq.${projectId}`, handler: () => void load() },
      { table: 'kitchen_ticket_items', filter: `project_id=eq.${projectId}`, handler: () => void load() },
    ],
    Boolean(projectId),
    // A gap in the socket means missed events with no replay: re-read on resume rather than
    // waiting out the 45s poll (audit 2026-12-27).
    () => void load()
  );

  // Belt to realtime's braces: a dropped socket, a sleeping tablet or a proxy that eats the
  // websocket must not freeze the board until someone reloads it. Cheap: two indexed reads.
  useEffect(() => {
    if (!projectId) return;
    const timer = setInterval(() => void load(), 45_000);
    return () => clearInterval(timer);
  }, [projectId, load]);

  const guard = (key: string) => {
    if (busy.current.has(key)) return false;
    busy.current.add(key);
    return true;
  };

  /**
   * Fires the order's next round and returns EVERY ticket it created — one per
   * station (phase 2b), or one stationless ticket on a café board. Empty when
   * nothing new was fired or the caller is not allowed.
   */
  const fire = useCallback(
    async (orderId: string): Promise<string[]> => {
      if (!guard(`fire:${orderId}`)) return [];
      try {
        const supabase = createClient();
        const { data, error } = await supabase.rpc('fire_kitchen_ticket', { p_order_id: orderId });
        if (error) {
          toast.error(humanError(error.message, 'فشل إرسال التذكرة للمطبخ'));
          return [];
        }
        await load();
        // Transitional: the deployed function returns uuid until the phase-2b migration
        // is applied, and this bundle is live before it. Normalise both shapes, so
        // firing never breaks on the order of the two deploys.
        const raw = data as string | string[] | null;
        return Array.isArray(raw) ? raw : raw ? [raw] : [];
      } finally {
        busy.current.delete(`fire:${orderId}`);
      }
    },
    [load]
  );

  const bump = useCallback(
    async (itemId: string) => {
      if (!guard(`item:${itemId}`)) return;
      try {
        const supabase = createClient();
        const { error } = await supabase.rpc('bump_kitchen_ticket_item', { p_ticket_item_id: itemId });
        if (error) {
          toast.error(humanError(error.message, 'فشل تعليم الطبق'));
          return;
        }
        await load();
      } finally {
        busy.current.delete(`item:${itemId}`);
      }
    },
    [load]
  );

  const unbump = useCallback(
    async (itemId: string) => {
      if (!guard(`item:${itemId}`)) return;
      try {
        const supabase = createClient();
        const { error } = await supabase.rpc('unbump_kitchen_ticket_item', { p_ticket_item_id: itemId });
        if (error) {
          toast.error(humanError(error.message, 'لا يمكن التراجع الآن'));
          return;
        }
        await load();
      } finally {
        busy.current.delete(`item:${itemId}`);
      }
    },
    [load]
  );

  const voidItem = useCallback(
    async (itemId: string, reason: string) => {
      if (!guard(`item:${itemId}`)) return;
      try {
        const supabase = createClient();
        const { error } = await supabase.rpc('void_kitchen_ticket_item', {
          p_ticket_item_id: itemId,
          p_reason: reason,
        });
        if (error) {
          toast.error(humanError(error.message, 'فشل إلغاء الطبق'));
          return;
        }
        await load();
      } finally {
        busy.current.delete(`item:${itemId}`);
      }
    },
    [load]
  );

  return { tickets, byOrder, fire, bump, unbump, voidItem, refresh: load };
}

/** RPC errors are codes, not sentences: say what the cook can act on. */
function humanError(message: string, fallback: string): string {
  if (message.includes('ORDER_PAID')) return 'الطلب مدفوع — الإلغاء هنا استرجاع من شاشة الطلبات';
  if (message.includes('ORDER_ALREADY_SERVED')) return 'الطلب خرج من المطبخ — لا يمكن التراجع';
  if (message.includes('ITEM_VOIDED') || message.includes('ITEM_ALREADY_VOID')) return 'هذا الطبق ملغى';
  if (message.includes('not authorized')) return 'لا تملك صلاحية هذه العملية';
  if (message.includes('ORDER_NOT_OPEN')) return 'الطلب مغلق';
  return fallback;
}
