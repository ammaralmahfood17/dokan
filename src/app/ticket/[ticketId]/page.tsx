import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import type { Metadata } from 'next';
import { getCurrentProject } from '@/lib/project';
import { createClient } from '@/lib/supabase/server';
import { DocketPrint } from './docket-print';

export const metadata: Metadata = {
  title: 'تذكرة مطبخ',
  robots: { index: false, follow: false },
};

type TicketRow = {
  id: string;
  order_id: string;
  round: number;
  status: string;
  fired_at: string;
  note: string | null;
  orders: {
    order_number: number;
    service_type: string | null;
    guest_label: string | null;
    tables: { number: number } | null;
  } | null;
};

type ItemRow = {
  id: string;
  name: string;
  quantity: number;
  addons: { name?: string }[] | null;
  notes: string | null;
  state: 'queued' | 'done' | 'void';
  void_reason: string | null;
};

const TYPE_LABEL: Record<string, string> = {
  dinein: 'طاولة',
  drivethru: 'درايف ثرو',
  walkin: 'كاونتر',
  delivery: 'توصيل',
  takeaway: 'سفري',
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

  const { data: ticket } = await supabase
    .from('kitchen_tickets')
    .select(
      'id, order_id, round, status, fired_at, note, orders(order_number, service_type, guest_label, tables(number))'
    )
    .eq('id', ticketId)
    .maybeSingle();

  if (!ticket) notFound();

  const { data: items } = await supabase
    .from('kitchen_ticket_items')
    .select('id, name, quantity, addons, notes, state, void_reason')
    .eq('ticket_id', ticketId)
    .order('created_at', { ascending: true });

  const t = ticket as unknown as TicketRow;
  const lines = (items ?? []) as ItemRow[];
  const live = lines.filter((l) => l.state !== 'void');

  const fired = new Date(t.fired_at).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Bahrain',
  });
  const day = new Date(t.fired_at).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Asia/Bahrain',
  });

  const serviceLabel = t.orders?.service_type
    ? (TYPE_LABEL[t.orders.service_type] ?? t.orders.service_type)
    : null;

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

      <div className="no-print mb-3 flex items-center justify-between gap-2 text-label">
        <Link href="/dashboard/kitchen" className="font-semibold text-[var(--color-primary)]">
          ← رجوع للشاشة
        </Link>
        <span className="text-[var(--color-text-secondary)]">تذكرة مطبخ — 80mm</span>
      </div>

      <header className="border-b-2 border-black pb-2 text-center">
        <p className="text-body font-extrabold">{ctx.project.name}</p>
        <p className="mt-0.5 text-h1 font-black leading-none tabular-nums" dir="ltr">
          #{String(t.orders?.order_number ?? 0).padStart(3, '0')}
        </p>
        <p className="mt-1 text-label font-bold">
          {serviceLabel ? `${serviceLabel} ` : ''}
          {t.orders?.tables?.number ? (
            <span className="tabular-nums" dir="ltr">
              {t.orders.tables.number}
            </span>
          ) : t.orders?.guest_label ? (
            t.orders.guest_label
          ) : null}
        </p>
        <p className="mt-1 text-caption tabular-nums" dir="ltr">
          {day} · {fired}
        </p>
      </header>

      {/* An extra round must say so, or the cook plates it as if round 1 never went. */}
      <p className="mt-2 border-2 border-black py-1 text-center text-body font-black">
        {t.round === 1 ? 'تذكرة التحضير' : `إضافة — دورة ${t.round}`}
      </p>

      <ul className="mt-2 list-none space-y-2 p-0">
        {live.map((l) => (
          <li key={l.id} className="border-b border-dashed border-black pb-1.5 last:border-0">
            <div className="flex items-baseline gap-1.5 text-h1 leading-tight">
              <span className="font-black tabular-nums" dir="ltr">
                {l.quantity}×
              </span>
              <span className="font-extrabold">{l.name}</span>
            </div>
            {l.addons && l.addons.length > 0 && (
              <p className="mt-0.5 text-body font-bold">
                + {l.addons.map((a) => a.name).filter(Boolean).join(' · ')}
              </p>
            )}
            {l.notes && <p className="mt-0.5 text-body font-bold">ملاحظة: {l.notes}</p>}
            {l.state === 'done' && <p className="text-caption font-bold">خرج</p>}
          </li>
        ))}
      </ul>

      {lines.some((l) => l.state === 'void') && (
        <div className="mt-2 border-t-2 border-black pt-1.5">
          <p className="text-caption font-black">ملغى — لا يُحضّر:</p>
          {lines
            .filter((l) => l.state === 'void')
            .map((l) => (
              <p key={l.id} className="text-body font-bold line-through">
                <span className="tabular-nums" dir="ltr">
                  {l.quantity}×
                </span>{' '}
                {l.name}
                {l.void_reason ? ` (${l.void_reason})` : ''}
              </p>
            ))}
        </div>
      )}

      {t.note && <p className="mt-2 text-body font-bold">ملاحظة: {t.note}</p>}

      <footer className="mt-2 border-t border-black pt-1 text-center text-caption tabular-nums" dir="ltr">
        {live.reduce((s, l) => s + l.quantity, 0)} items · {t.id.slice(0, 8)}
      </footer>

      <DocketPrint auto={print === '1'} />
    </main>
  );
}
