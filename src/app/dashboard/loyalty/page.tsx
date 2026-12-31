import { redirect } from 'next/navigation';
import { getCurrentProject } from '@/lib/project';
import { getSiteUrl } from '@/lib/site-url';
import { createClient } from '@/lib/supabase/server';
import { LoyaltyClient, type LoyaltyEventRow } from './loyalty-client';

export const dynamic = 'force-dynamic';

// Phase 6 — «الولاء»: the stamp card at the counter. Read with the staff session so RLS
// (membership) is the boundary; every WRITE goes through a SECURITY DEFINER RPC, because
// a client-writable ledger is a client-editable balance.
export default async function LoyaltyPage() {
  const ctx = await getCurrentProject();
  if (!ctx) redirect('/onboarding');

  const supabase = await createClient();
  const { data: events } = await supabase
    .from('loyalty_events')
    .select('id, kind, stamps, note, created_at, customers(phone, name)')
    .eq('project_id', ctx.project.id)
    .order('created_at', { ascending: false })
    .limit(20);

  return (
    <LoyaltyClient
      projectId={ctx.project.id}
      projectSlug={ctx.project.slug}
      initialEvents={(events ?? []) as unknown as LoyaltyEventRow[]}
      siteUrl={getSiteUrl()}
    />
  );
}
