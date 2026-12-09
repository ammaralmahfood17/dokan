import { requireCurrentProjectRole } from '@/lib/project';
import { createClient } from '@/lib/supabase/server';
import { SettingsClient } from './settings-client';

export default async function SettingsPage() {
  const ctx = await requireCurrentProjectRole(['owner']);

  // Phase 0: the cash-rounding policy the POS reads at settlement. One active row
  // per project (a partial unique index enforces it); the card saves into it.
  const supabase = await createClient();
  const { data: rounding } = await supabase
    .from('cash_rounding_profiles')
    .select('id, precision, mode, only_cash')
    .eq('project_id', ctx.project.id)
    .eq('is_active', true)
    .maybeSingle();

  return (
    <SettingsClient
      project={ctx.project}
      projectId={ctx.project.id}
      expiryDaysLeft={ctx.subscriptionDaysLeft}
      rounding={
        rounding
          ? {
              id: rounding.id,
              precision: Number(rounding.precision),
              mode: rounding.mode,
              onlyCash: Boolean(rounding.only_cash),
            }
          : null
      }
    />
  );
}
