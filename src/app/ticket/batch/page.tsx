import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import type { Metadata } from 'next';
import { getCurrentProject } from '@/lib/project';
import { createClient } from '@/lib/supabase/server';
import { DocketPrint } from '../docket-print';
import { DocketBody, type DocketLine, type DocketTicket } from '../docket-body';

export const metadata: Metadata = {
  title: 'تذاكر مطبخ',
  robots: { index: false, follow: false },
};

// The paper for ONE fire across a split kitchen: phase 2b creates one ticket per
// station, and each station gets its own 80mm page in the same print job — the bar
// cook tears off the bar docket, the grill cook the grill one, and neither carries the
// other's work. `station` narrows it to the screen that asked, because a bar printer
// has no business printing the grill's paper.
//
// RLS authorises: `.in('id', ids)` returns only tickets this member may read, so a
// hand-edited URL prints nothing rather than someone else's orders.
const MAX_DOCKETS = 12;

export default async function BatchDocketPage({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string; print?: string; station?: string }>;
}) {
  const { ids, print, station } = await searchParams;

  const wanted = (ids ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, MAX_DOCKETS);

  const ctx = await getCurrentProject();
  if (!ctx) redirect('/onboarding');
  if (wanted.length === 0) notFound();

  const supabase = await createClient();

  const ORDERS = 'orders(order_number, service_type, guest_label, tables(number))';
  const COLUMNS = 'id, order_id, round, status, fired_at, note, station_id';
  // Same transitional fallback as the board: without the 2b migration there is no
  // kitchen_stations table and no station_id column, and either name fails the whole
  // select — which would print nothing at all.
  const readTickets = (columns: string) =>
    supabase.from('kitchen_tickets').select(columns).in('id', wanted);

  let { data: ticketRaw, error: ticketsError } = await readTickets(`${COLUMNS}, ${ORDERS}, kitchen_stations(name)`);
  if (ticketsError) ({ data: ticketRaw } = await readTickets(`${COLUMNS}, ${ORDERS}`));

  type BatchTicket = {
    id: string;
    station_id?: string | null;
    kitchen_stations?: { name: string } | null;
  };
  const ticketRows = (ticketRaw ?? []) as unknown as BatchTicket[];

  // Keep the order the board sent (a round is printed in the order it was fired), and
  // drop the stations this screen is not working.
  const byId = new Map(ticketRows.map((t) => [t.id, t]));
  const tickets = wanted
    .map((id) => byId.get(id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t))
    .filter((t) => (station ? t.station_id === station : true));

  if (tickets.length === 0) {
    return (
      <main dir="rtl" className="p-6 text-center">
        <p className="text-label font-bold text-[var(--color-text)]">لا تذاكر لهذه المحطة</p>
        <Link href="/dashboard/kitchen" className="mt-3 inline-block text-label text-[var(--color-primary)]">
          ← رجوع لشاشة المطبخ
        </Link>
      </main>
    );
  }

  const { data: itemRows } = await supabase
    .from('kitchen_ticket_items')
    .select('id, ticket_id, name, quantity, addons, notes, state, void_reason')
    .in('ticket_id', tickets.map((t) => t.id))
    .order('created_at', { ascending: true });

  const grouped = new Map<string, DocketLine[]>();
  for (const row of itemRows ?? []) {
    const arr = grouped.get(row.ticket_id) ?? [];
    arr.push(row as unknown as DocketLine);
    grouped.set(row.ticket_id, arr);
  }

  return (
    <main dir="rtl" className="dockets mx-auto bg-white text-black">
      <style>{`
        /* One 80mm page per station docket. The page size is the paper, so the only
           thing deciding the break is the rule below. */
        @page { size: 80mm auto; margin: 0; }
        @media print {
          html, body { margin: 0 !important; padding: 0 !important; background: white !important; }
          .docket { width: 72mm !important; padding: 3mm !important; break-inside: avoid; }
          .docket + .docket { break-before: page; }
          .no-print { display: none !important; }
        }
        .docket { width: 72mm; padding: 3mm; }
      `}</style>

      <h1 className="sr-only">طباعة تذاكر المطبخ — {tickets.length} تذكرة</h1>

      <div className="no-print mb-3 flex items-center justify-between gap-2 text-label">
        <Link href="/dashboard/kitchen" className="font-semibold text-[var(--color-primary)]">
          ← رجوع للشاشة
        </Link>
        <span className="text-[var(--color-text-secondary)]">
          {tickets.length === 1 ? 'تذكرة مطبخ — 80mm' : `${tickets.length} تذاكر — 80mm`}
        </span>
      </div>

      {tickets.map((t) => (
        <section key={t.id} className="docket">
          <DocketBody
            projectName={ctx.project.name}
            ticket={t as unknown as DocketTicket}
            lines={grouped.get(t.id) ?? []}
          />
        </section>
      ))}

      <DocketPrint auto={print === '1'} />
    </main>
  );
}
