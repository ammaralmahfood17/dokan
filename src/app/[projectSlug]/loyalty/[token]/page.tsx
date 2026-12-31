import type { Metadata } from 'next';
import { getPublicProject } from '@/lib/public-project';
import { Unavailable } from '@/components/menu/unavailable';
import { LoyaltyCardClient } from './card-client';

/**
 * بطاقة الولاء (PROD-05) — the read-only card a cashier hands to ONE customer as a
 * link/QR. The token in the path is the credential; only its sha256 is stored, so the
 * page asks /api/public/loyalty-card with the token and never reads the database here.
 *
 * It only SHOWS the balance — earning and redeeming stay at the till. The URL carries
 * the token, so the response opts out of referrers (next.config.ts, same as the menu)
 * and out of search indexes (metadata below).
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'بطاقة الولاء | دكان',
  robots: { index: false, follow: false },
};

export default async function LoyaltyCardPage({
  params,
}: {
  params: Promise<{ projectSlug: string; token: string }>;
}) {
  const { projectSlug, token } = await params;
  const project = await getPublicProject(projectSlug);
  if (!project) return <Unavailable kind="store" />;

  return <LoyaltyCardClient projectSlug={projectSlug} token={token} storeName={project.name} />;
}
