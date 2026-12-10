import type { Metadata } from 'next';
import { getCachedProject } from '@/lib/storefront-data';
import { Unavailable } from '@/components/menu/unavailable';
import { WaitClient } from './wait-client';

// Phase 8 — the customer's queue page (Wave 2). Public, no account: the token in
// the link is the credential, and the page never shows another customer's row.
export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ projectSlug: string }>;
}): Promise<Metadata> {
  const { projectSlug } = await params;
  const project = await getCachedProject(projectSlug);
  if (!project) return { title: 'قائمة الانتظار', robots: { index: false, follow: false } };
  return {
    title: `${project.name} — قائمة الانتظار`,
    robots: { index: false, follow: false },
  };
}

export default async function WaitPage({
  params,
}: {
  params: Promise<{ projectSlug: string }>;
}) {
  const { projectSlug } = await params;
  const project = await getCachedProject(projectSlug);
  if (!project) return <Unavailable kind="store" />;
  return <WaitClient slug={project.slug} storeName={project.name} />;
}
