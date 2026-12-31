import { notFound } from 'next/navigation';
import Link from 'next/link';
import { requireCurrentProjectRole } from '@/lib/project';
import { createClient } from '@/lib/supabase/server';
import { PrintButton } from './print-button';

export const dynamic = 'force-dynamic';

type Payload = {
  kind?: 'invoice' | 'credit_note';
  fiscal_title: 'simplified' | 'full' | 'none';
  corrects?: { invoice_id: string; invoice_number: string; invoice_issued_at: string };
  reason?: string | null;
  invoice: { number: string; order_number: number; business_day: string; issued_at: string; currency: string };
  seller: {
    name_ar: string | null;
    name_en: string | null;
    vat_number: string | null;
    cr_number: string | null;
    address_ar: string | null;
    address_en: string | null;
    vat_rate: number | null;
    footer_ar: string | null;
    footer_en: string | null;
  };
  buyer: { name: string | null; vat_number: string | null; address: string | null } | null;
  lines: Array<{
    name: string;
    quantity: number;
    unit_price_gross: number;
    line_gross: number;
    line_net: number;
    line_vat: number;
  }>;
  totals: {
    net: number;
    vat: number;
    gross: number;
    rounding_delta: number;
    amount_paid: number;
    change: number;
    payment_methods: string | null;
    prices_include_vat: boolean;
  };
};

const TITLES = {
  simplified: { ar: 'فاتورة ضريبية مبسطة', en: 'Simplified Tax Invoice' },
  full: { ar: 'فاتورة ضريبية', en: 'Tax Invoice' },
  none: { ar: 'إيصال', en: 'Receipt' },
} as const;

const METHOD_LABELS: Record<string, string> = {
  cash: 'نقداً',
  benefitpay: 'BenefitPay',
  link: 'رابط دفع',
  other: 'أخرى',
};

function money(value: number, currency: string, decimals = 3) {
  return `${value.toFixed(decimals)} ${currency}`;
}

export default async function ReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<{ doc?: string }>;
}) {
  const { orderId } = await params;
  const { doc } = await searchParams;
  // A receipt names the customer's money: owner, manager and staff may print it.
  const ctx = await requireCurrentProjectRole(['owner', 'manager', 'staff']);
  const supabase = await createClient();

  const { data: order } = await supabase
    .from('orders')
    .select('id, project_id, paid_at')
    .eq('id', orderId)
    .eq('project_id', ctx.project.id)
    .maybeSingle();
  if (!order) notFound();

  // Idempotent: an existing snapshot is returned untouched, so reprinting can
  // never rewrite what the customer was handed (10-year retention, spec 60).
  const { data: invoiceId } = await supabase.rpc('issue_invoice', { p_order_id: orderId });
  const { data: documents } = await supabase
    .from('invoices')
    .select('id, number, issued_at, fiscal_title, payload, hash, kind')
    .eq('order_id', orderId);

  const invoice = documents?.find((d) => d.kind === 'invoice') ?? null;
  const creditNote = documents?.find((d) => d.kind === 'credit_note') ?? null;
  if (!invoice && !creditNote) notFound();

  // A refunded sale has TWO documents. `?doc=credit` prints the correction; the
  // default stays the invoice, so an old link never changes what it shows.
  const isCredit = doc === 'credit' && Boolean(creditNote);
  const current = isCredit ? creditNote : (invoice ?? creditNote);
  if (!current) notFound();

  const payload = current.payload as unknown as Payload;
  const { seller, buyer, lines, totals, invoice: meta } = payload;
  const title = isCredit
    ? { ar: 'إشعار دائن ضريبي', en: 'Tax Credit Note' }
    : (TITLES[payload.fiscal_title] ?? TITLES.none);
  const currency = meta.currency || ctx.project.currency;
  const issued = new Date(meta.issued_at);

  return (
    <main className="min-h-dvh bg-[var(--color-surface-sunken)] print:bg-white">
      <div className="mx-auto max-w-[440px] p-4 print:max-w-none print:p-0">
        <div className="mb-3 flex items-center justify-between print:hidden">
          <Link href="/dashboard/orders" className="text-small font-semibold text-[var(--color-text-secondary)]">
            ← الطلبات
          </Link>
          <PrintButton />
        </div>

        <article className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-white p-5 text-caption leading-relaxed text-[var(--color-text)] print:border-0 print:p-0">
          <header className="border-b border-dashed border-[var(--color-border)] pb-3 text-center">
            <h1 className="text-base font-bold">{title.ar}</h1>
            <p className="text-caption text-[var(--color-text-secondary)]" dir="ltr">
              {title.en}
            </p>
            <p className="mt-2 font-bold">{seller.name_ar || ctx.project.name}</p>
            {seller.name_en && (
              <p className="text-caption" dir="ltr">
                {seller.name_en}
              </p>
            )}
            {seller.address_ar && <p className="text-caption">{seller.address_ar}</p>}
            {seller.vat_number && (
              <p className="text-caption tabular-nums" dir="ltr">
                VAT: {seller.vat_number}
              </p>
            )}
            {seller.cr_number && (
              <p className="text-caption tabular-nums" dir="ltr">
                CR: {seller.cr_number}
              </p>
            )}
          </header>

          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 border-b border-dashed border-[var(--color-border)] py-3 text-caption">
            <dt className="text-[var(--color-text-secondary)]">رقم الفاتورة</dt>
            <dd className="text-end font-semibold tabular-nums" dir="ltr">
              {current.number}
            </dd>
            <dt className="text-[var(--color-text-secondary)]">رقم الطلب</dt>
            <dd className="text-end text-h2 font-bold tabular-nums" dir="ltr">
              {meta.order_number}
            </dd>
            <dt className="text-[var(--color-text-secondary)]">التاريخ</dt>
            <dd className="text-end font-semibold tabular-nums" dir="ltr">
              {issued.toLocaleString('en-GB', {
                timeZone: 'Asia/Bahrain',
                dateStyle: 'short',
                timeStyle: 'short',
              })}
            </dd>
            {totals.payment_methods && (
              <>
                <dt className="text-[var(--color-text-secondary)]">طريقة الدفع</dt>
                <dd className="text-end font-semibold">
                  {totals.payment_methods
                    .split('/')
                    .map((m) => METHOD_LABELS[m] ?? m)
                    .join(' + ')}
                </dd>
              </>
            )}
          </dl>

          {/* A credit note is only valid as a correction of a named document. */}
          {isCredit && payload.corrects && (
            <section className="border-b border-dashed border-[var(--color-border)] py-3 text-caption">
              <p>
                تُصحّح الفاتورة رقم{' '}
                <span className="font-semibold tabular-nums" dir="ltr">
                  {payload.corrects.invoice_number}
                </span>
              </p>
              {payload.reason && <p className="mt-1 text-[var(--color-text-secondary)]">السبب: {payload.reason}</p>}
              <a
                href={`/receipt/${orderId}`}
                className="mt-2 inline-block font-semibold text-[var(--color-primary)] print:hidden"
              >
                عرض الفاتورة الأصلية ↗
              </a>
            </section>
          )}

          {!isCredit && creditNote && (
            <p className="border-b border-dashed border-[var(--color-border)] py-2 text-caption">
              <a
                href={`/receipt/${orderId}?doc=credit`}
                className="font-semibold text-[var(--color-primary)] print:hidden"
              >
                يوجد إشعار دائن لهذه الفاتورة ↗
              </a>
            </p>
          )}

          {buyer && (
            <section className="border-b border-dashed border-[var(--color-border)] py-3 text-caption">
              <h2 className="mb-1 font-bold">بيانات المشتري</h2>
              {buyer.name && <p>{buyer.name}</p>}
              {buyer.address && <p className="text-[var(--color-text-secondary)]">{buyer.address}</p>}
              {buyer.vat_number && (
                <p className="tabular-nums" dir="ltr">
                  VAT: {buyer.vat_number}
                </p>
              )}
            </section>
          )}

          <table className="w-full border-b border-dashed border-[var(--color-border)] py-2 text-caption">
            <thead>
              <tr className="text-[var(--color-text-secondary)]">
                <th className="py-2 text-start font-semibold">الصنف</th>
                <th className="py-2 text-center font-semibold">الكمية</th>
                <th className="py-2 text-end font-semibold">قبل الضريبة</th>
                <th className="py-2 text-end font-semibold">الإجمالي</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, i) => (
                <tr key={i} className="border-t border-[var(--color-border)]">
                  <td className="py-1.5">{line.name}</td>
                  <td className="py-1.5 text-center tabular-nums" dir="ltr">
                    {line.quantity}
                  </td>
                  <td className="py-1.5 text-end tabular-nums" dir="ltr">
                    {line.line_net.toFixed(3)}
                  </td>
                  <td className="py-1.5 text-end tabular-nums" dir="ltr">
                    {line.line_gross.toFixed(3)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <dl className="space-y-1 py-3 text-caption">
            <div className="flex justify-between">
              <dt className="text-[var(--color-text-secondary)]">الإجمالي قبل الضريبة</dt>
              <dd className="tabular-nums" dir="ltr">
                {money(totals.net, currency)}
              </dd>
            </div>
            {seller.vat_rate !== null && (
              <div className="flex justify-between">
                <dt className="text-[var(--color-text-secondary)]">
                  ضريبة القيمة المضافة ({seller.vat_rate}%)
                </dt>
                <dd className="tabular-nums" dir="ltr">
                  {money(totals.vat, currency)}
                </dd>
              </div>
            )}
            {totals.rounding_delta !== 0 && (
              <div className="flex justify-between">
                <dt className="text-[var(--color-text-secondary)]">التقريب النقدي</dt>
                <dd className="tabular-nums" dir="ltr">
                  {money(totals.rounding_delta, currency)}
                </dd>
              </div>
            )}
            <div className="flex justify-between border-t border-[var(--color-border)] pt-2 text-body font-bold">
              <dt>الإجمالي المستحق</dt>
              <dd className="tabular-nums" dir="ltr">
                {money(totals.gross, currency)}
              </dd>
            </div>
            {!isCredit && totals.amount_paid > 0 && (
              <div className="flex justify-between">
                <dt className="text-[var(--color-text-secondary)]">المدفوع</dt>
                <dd className="tabular-nums" dir="ltr">
                  {money(totals.amount_paid, currency)}
                </dd>
              </div>
            )}
            {!isCredit && totals.change > 0 && (
              <div className="flex justify-between">
                <dt className="text-[var(--color-text-secondary)]">الباقي</dt>
                <dd className="tabular-nums" dir="ltr">
                  {money(totals.change, currency)}
                </dd>
              </div>
            )}
          </dl>

          <footer className="border-t border-dashed border-[var(--color-border)] pt-3 text-center text-caption text-[var(--color-text-secondary)]">
            {totals.prices_include_vat && <p>الأسعار تشمل ضريبة القيمة المضافة</p>}
            {seller.footer_ar && <p>{seller.footer_ar}</p>}
            {seller.footer_en && (
              <p dir="ltr" className="mt-1">
                {seller.footer_en}
              </p>
            )}
            {/* The stored snapshot's hash: what makes a reprint verifiable
                against the original document without re-deriving it. */}
            <p className="mt-2 break-all font-mono text-caption tabular-nums" dir="ltr">
              sha256:{String((current as { hash?: string }).hash ?? '').slice(0, 32)}
            </p>
          </footer>
        </article>
      </div>
    </main>
  );
}
