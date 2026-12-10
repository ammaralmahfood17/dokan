import { redirect } from 'next/navigation';
import { getCurrentProject } from '@/lib/project';
import { WaitlistClient } from './waitlist-client';

export const dynamic = 'force-dynamic';

// Phase 8 — «قائمة الانتظار»: the staff side. Reads with the staff session so RLS
// (membership) is the boundary; every state change goes through `waitlist_advance`.
export default async function WaitlistPage() {
  const ctx = await getCurrentProject();
  if (!ctx) redirect('/onboarding');
  return <WaitlistClient projectId={ctx.project.id} />;
}
