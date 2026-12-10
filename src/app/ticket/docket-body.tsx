// The kitchen docket's paper — the same markup for one reprint and for a batch of
// one-per-station dockets, so the two can never drift apart.
//
// No prices and no customer name: the kitchen does not need either, and printing money
// on the prep path is how the receipt ends up in the bin. What it DOES carry since
// phase 2b is the station, because a plain ticket in a two-line kitchen is an argument.

export type DocketTicket = {
  id: string;
  round: number;
  fired_at: string;
  note: string | null;
  orders: {
    order_number: number;
    service_type: string | null;
    guest_label: string | null;
    tables: { number: number } | null;
  } | null;
  /** Phase 2b — NULL on a board with no stations. */
  kitchen_stations: { name: string } | null;
};

export type DocketLine = {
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

export function DocketBody({
  projectName,
  ticket,
  lines,
}: {
  projectName: string;
  ticket: DocketTicket;
  lines: DocketLine[];
}) {
  const live = lines.filter((l) => l.state !== 'void');

  const fired = new Date(ticket.fired_at).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Bahrain',
  });
  const day = new Date(ticket.fired_at).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Asia/Bahrain',
  });

  const serviceLabel = ticket.orders?.service_type
    ? (TYPE_LABEL[ticket.orders.service_type] ?? ticket.orders.service_type)
    : null;
  const station = ticket.kitchen_stations?.name ?? null;

  return (
    <>
      <header className="border-b-2 border-black pb-2 text-center">
        <p className="text-body font-extrabold">{projectName}</p>
        <p className="mt-0.5 text-h1 font-black leading-none tabular-nums" dir="ltr">
          #{String(ticket.orders?.order_number ?? 0).padStart(3, '0')}
        </p>
        <p className="mt-1 text-label font-bold">
          {serviceLabel ? `${serviceLabel} ` : ''}
          {ticket.orders?.tables?.number ? (
            <span className="tabular-nums" dir="ltr">
              {ticket.orders.tables.number}
            </span>
          ) : ticket.orders?.guest_label ? (
            ticket.orders.guest_label
          ) : null}
        </p>
        <p className="mt-1 text-caption tabular-nums" dir="ltr">
          {day} · {fired}
        </p>
      </header>

      {/* An extra round must say so, or the cook plates it as if round 1 never went. */}
      <p className="mt-2 border-2 border-black py-1 text-center text-body font-black">
        {ticket.round === 1 ? 'تذكرة التحضير' : `إضافة — دورة ${ticket.round}`}
      </p>

      {/* The station is the one line that decides who picks this paper up. */}
      {station && (
        <p className="mt-1 text-center text-h3 font-black" data-station>
          {station}
        </p>
      )}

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

      {ticket.note && <p className="mt-2 text-body font-bold">ملاحظة: {ticket.note}</p>}

      <footer className="mt-2 border-t border-black pt-1 text-center text-caption tabular-nums" dir="ltr">
        {live.reduce((s, l) => s + l.quantity, 0)} items · {ticket.id.slice(0, 8)}
      </footer>
    </>
  );
}
