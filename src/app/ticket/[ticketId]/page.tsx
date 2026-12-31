import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import type { Metadata } from 'next';
import { getCurrentProject } from '@/lib/project';
import { createClient } from '@/lib/supabase/server';
import { DocketPrint } from '../docket-print';
import { DocketBody, type DocketLine, type DocketTicket } from '../docket-body';

export const metadata: Metadata = {
  title: 'تذكرة مطبخ',
  robots: { index: false, follow: false },
};

// The kitchen docket: 80mm, no prices, no customer name. RLS does the authorising —
// a membership policy on kitchen_tickets means a stranger's id returns nothing and
// this renders 404, not a leaked ticket.
export default async function TicketDocketPage({
  params,
  searchParams,
}: {
  params: Promise<{ ticketId: string }>;
  searchParams: Promise<{ print?: string }>;
}) {
  const { ticketId } = await params;
  const { print } = await searchParams;

  const ctx = await getCurrentProject();
  if (!ctx) redirect('/onboarding');

  const supabase = await createClient();

  // The station name is joined in for the docket header. It only exists after the
  // pending phase-2b migration; the fallback keeps today's dockets printing during the
  // window between the bundle going live and the DDL being applied.
  const ORDERS = 'orders(order_number, service_type, guest_label, tables(number))';
  const readTicket = (columns: string) =>
    supabase.from('kitchen_tickets').select(columns).eq('id', ticketId).maybeSingle();

  let { data: ticket, error: ticketError } = await readTicket(`id, order_id, round, status, fired_at, note, ${ORDERS}, kitchen_stations(name)`);
  if (ticketError) ({ data: ticket } = await readTicket(`id, order_id, round, status, fired_at, note, ${ORDERS}`));

  if (!ticket) notFound();

  const { data: items } = await supabase
    .from('kitchen_ticket_items')
    .select('id, name, quantity, addons, notes, state, void_reason')
    .eq('ticket_id', ticketId)
    .order('created_at', { ascending: true });

  return (
    <main dir="rtl" className="docket mx-auto bg-white text-black">
      <style>{`
        /* 80mm thermal: the page size is the paper, and margins are the printer's,
           so the layout is the only thing deciding line breaks. */
        @page { size: 80mm auto; margin: 0; }
        @media print {
          html, body { margin: 0 !important; padding: 0 !important; background: white !important; }
          .docket { width: 72mm !important; padding: 3mm !important; }
          .no-print { display: none !important; }
        }
        .docket { width: 72mm; padding: 3mm; }
      `}</style>

      <h1 className="sr-only">
        تذكرة مطبخ — طلب #
        {String((ticket as unknown as DocketTicket).orders?.order_number ?? '').padStart(3, '0')} — دورة{' '}
        {(ticket as unknown as DocketTicket).round}
      </h1>

      <div className="no-print mb-3 flex items-center justify-between gap-2 text-label">
        <Link href="/dashboard/kitchen" className="font-semibold text-[var(--color-primary)]">
          ← رجوع للشاشة
        </Link>
        <span className="text-[var(--color-text-secondary)]">تذكرة مطبخ — 80mm</span>
      </div>

      <DocketBody
        projectName={ctx.project.name}
        ticket={ticket as unknown as DocketTicket}
        lines={(items ?? []) as DocketLine[]}
      />

      <DocketPrint auto={print === '1'} />
    </main>
  );
}
