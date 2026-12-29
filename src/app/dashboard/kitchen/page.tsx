import { redirect } from 'next/navigation';
import { getCurrentProject } from '@/lib/project';
import { createClient } from '@/lib/supabase/server';
import { KitchenClient } from './kitchen-client';
import type { Order, OrderItem } from '@/lib/types';
import type { ServiceRequestRow } from '@/components/dashboard/kitchen/use-kitchen-service-requests';
import type { TicketWithItems } from '@/components/dashboard/kitchen/use-kitchen-rounds';
import { summarizePrep } from '@/lib/kitchen-stats';

export default async function KitchenPage() {
  const ctx = await getCurrentProject();
  if (!ctx) redirect('/onboarding');

  const supabase = await createClient();

  // Fetch ALL active tickets, paged (1000/page) — a plain limit(50) silently
  // dropped the OLDEST tickets on a busy shift, exactly the ones the cook
  // needs to see first. Matches the analytics collectOrders pattern.
  const PAGE = 1000;

  // Prep-time numbers for the current business day are computed from the rounds
  // themselves: no counters to drift, no second source of truth. The window is the
  // Bahrain calendar day the kitchen is actually working in.
  // Asia/Bahrain is UTC+3 with no DST, so the day boundary is exact once the date is
  // read in that zone — `new Date(localeString)` would depend on the server's locale.
  const ymd = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bahrain',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const dayStart = new Date(`${ymd}T00:00:00+03:00`);

  // The ticket pages and the open service requests are INDEPENDENT reads, so
  // they share one barrier. The paging loop stays sequential (page N decides
  // whether page N+1 exists), but waiting for it before asking for the service
  // requests added a whole round trip (~150ms) to every kitchen render.
  const WIDE_TICKETS = 'id, order_id, round, status, fired_at, served_at, note, station_id';
  const NARROW_TICKETS = 'id, order_id, round, status, fired_at, served_at, note';
  const readTickets = (columns: string) =>
    supabase
      .from('kitchen_tickets')
      .select(columns)
      .eq('project_id', ctx.project.id)
      .neq('status', 'cancelled')
      .order('fired_at', { ascending: true });

  // Everything the board needs is independent: open orders, service requests,
  // alert counts, stations, the round tickets and today's served tickets. They
  // share ONE barrier — the page used to run tickets → servedToday → servedItems
  // → ticketItems in sequence, four round trips (~150ms each per the dashboard's
  // own measurement) on the screen a kitchen keeps open all shift.
  const [
    allOrders,
    serviceRequestsResult,
    notificationState,
    stationsResult,
    ticketsResult,
    servedTodayResult,
  ] = await Promise.all([
    (async () => {
      const rows: unknown[] = [];
      let from = 0;
      for (;;) {
        const { data } = await supabase
          .from('orders')
          .select('*, tables(number), order_items(*)')
          .eq('project_id', ctx.project.id)
          .in('status', ['pending', 'preparing', 'ready'])
          .is('service_type', null)
          .order('created_at', { ascending: true })
          .range(from, from + PAGE - 1);
        if (!data || data.length === 0) break;
        rows.push(...data);
        if (data.length < PAGE) break;
        from += PAGE;
      }
      return rows;
    })(),
    // Open «طلب موظف / طلب فاتورة» rows — staff-facing, so the RLS policy on
    // service_requests (project members) is the boundary; this client is the
    // signed-in staff session, not the service role.
    supabase
      .from('service_requests')
      .select('id,type,created_at,table_id,approved_at,tables(number)')
      .eq('project_id', ctx.project.id)
      .eq('is_resolved', false)
      .order('created_at', { ascending: true }),
    // Alert wiring for the banner. Both counts are head-only, so this costs no rows:
    //   • telegram_links — project members may read it (RLS: is_project_member);
    //   • push_subscriptions — RLS is per-user, so this is THIS staff member's devices,
    //     and the project filter is not implied by it: without the eq() the count is
    //     their devices across EVERY store they work in (2026-12-14 review).
    (async () => {
      const [{ count: telegram }, { count: push }] = await Promise.all([
        supabase
          .from('telegram_links')
          .select('*', { count: 'exact', head: true })
          .eq('project_id', ctx.project.id),
        supabase
          .from('push_subscriptions')
          .select('*', { count: 'exact', head: true })
          .eq('project_id', ctx.project.id),
      ]);
      return { telegramLinked: (telegram ?? 0) > 0, pushDevices: push ?? 0 };
    })(),
    // Phase 2b: the kitchens this shop splits into. A café has none and never sees
    // the concept; a restaurant gets one tab per station. Read as a member — the
    // policy on kitchen_stations is is_project_member, so a stranger gets [].
    supabase
      .from('kitchen_stations')
      .select('id, name, position')
      .eq('project_id', ctx.project.id)
      .eq('is_active', true)
      .order('position', { ascending: true })
      .order('name', { ascending: true }),
    readTickets(WIDE_TICKETS),
    supabase
      .from('kitchen_tickets')
      .select('id, fired_at, served_at')
      .eq('project_id', ctx.project.id)
      .eq('status', 'served')
      .gte('fired_at', dayStart.toISOString()),
  ]);
  const serviceRequests = serviceRequestsResult.data;

  // Phase 2: this shift's rounds with their lines. The two item reads depend on
  // the ids just fetched, so they are PAIRED in one second barrier (the wide
  // ticket select falls back to the pre-station column list on error).
  let ticketRaw = ticketsResult.data;
  if (ticketsResult.error) ({ data: ticketRaw } = await readTickets(NARROW_TICKETS));
  const ticketRows = ticketRaw as unknown as
    | { id: string; station_id?: string | null }[]
    | null;
  const servedToday = servedTodayResult.data as
    | { id: string; fired_at: string; served_at: string | null }[]
    | null;

  const ticketIds = (ticketRows ?? []).map((t) => t.id);
  const servedIds = (servedToday ?? []).map((t) => t.id);

  const [ticketItemsResult, servedItemsResult] = await Promise.all([
    ticketIds.length > 0
      ? supabase
          .from('kitchen_ticket_items')
          .select(
            'id, ticket_id, order_item_id, name, quantity, addons, notes, state, done_at, voided_at, void_reason'
          )
          .in('ticket_id', ticketIds)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    servedIds.length > 0
      ? supabase
          .from('kitchen_ticket_items')
          .select('name, done_at, ticket_id')
          .in('ticket_id', servedIds)
          .eq('state', 'done')
      : Promise.resolve({
          data: [] as { name: string; done_at: string | null; ticket_id: string }[],
        }),
  ]);

  const prepStats = summarizePrep(
    (servedToday ?? []) as { id: string; fired_at: string; served_at: string | null }[],
    (servedItemsResult.data ?? []) as {
      name: string;
      done_at: string | null;
      ticket_id: string;
    }[]
  );

  let initialTickets: TicketWithItems[] = [];
  if (ticketRows && ticketRows.length > 0) {
    const itemRows = ticketItemsResult.data as
      | { id: string; ticket_id: string }[]
      | null;
    const grouped = new Map<string, NonNullable<typeof itemRows>>();
    for (const it of itemRows ?? []) {
      const arr = grouped.get(it.ticket_id) ?? [];
      arr.push(it);
      grouped.set(it.ticket_id, arr);
    }
    initialTickets = ticketRows.map((t) => ({
      ...(t as unknown as Omit<TicketWithItems, 'items'>),
      station_id: t.station_id ?? null,
      items: (grouped.get(t.id) ?? []) as unknown as TicketWithItems['items'],
    }));
  }

  return (
    <KitchenClient
      projectId={ctx.project.id}
      projectName={ctx.project.name}
      currency={ctx.project.currency}
      initialOrders={
        allOrders as (Order & {
          tables?: { number: number } | null;
          order_items?: OrderItem[];
        })[]
      }
      initialServiceRequests={(serviceRequests ?? []) as unknown as ServiceRequestRow[]}
      notificationState={notificationState}
      initialTickets={initialTickets}
      initialStations={(stationsResult.data ?? []) as { id: string; name: string }[]}
      prepStats={prepStats}
    />
  );
}
