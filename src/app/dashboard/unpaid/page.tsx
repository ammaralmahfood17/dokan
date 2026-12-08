import { redirect } from 'next/navigation';
import { getCurrentProject } from '@/lib/project';
import { createClient } from '@/lib/supabase/server';
import { groupUnpaidDebts, type UnpaidOrder } from '@/lib/unpaid-debts';
import { UnpaidClient } from './unpaid-client';

export const dynamic = 'force-dynamic';

/**
 * «المستحقات» — every consumption order that has not been paid, across open
 * and closed tables and earlier days. Closing a table does not hide a debt:
 * the order stays unpaid, and this page is where it is chased.
 */
export default async function UnpaidPage() {
  const ctx = await getCurrentProject();
  if (!ctx) redirect('/onboarding');

  const supabase = await createClient();

  // Money owed can outlive a day, so this is not a "today" query. Paged like
  // the orders screen (1000/page, hard stop) rather than one unbounded read.
  const rows: UnpaidOrder[] = [];
  for (let page = 0; page < 5; page++) {
    const { data } = await supabase
      .from('orders')
      .select(
        'id, order_number, guest_id, guest_label, total_amount, created_at, table_id, type, tables(number)'
      )
      .eq('project_id', ctx.project.id)
      .is('paid_at', null)
      .neq('status', 'cancelled')
      .is('service_type', null)
      .gt('total_amount', 0)
      .order('created_at', { ascending: true })
      .range(page * 1000, page * 1000 + 999);

    if (!data?.length) break;
    rows.push(...(data as unknown as UnpaidOrder[]));
    if (data.length < 1000) break;
  }

  const groups = groupUnpaidDebts(rows, ctx.project.currency);

  return <UnpaidClient groups={groups} currency={ctx.project.currency} />;
}
