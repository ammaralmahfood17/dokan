import type { Metadata } from 'next';
import { getCachedProject } from '@/lib/storefront-data';
import { Unavailable } from '@/components/menu/unavailable';
import { StatusBoard } from './status-board';

// Phase 3 — the board a shop puts on a TV in the pickup area. Public and tokenless:
// it shows numbers only, so the URL is not a secret (spec 85 R-4.3, R-4.13). The
// per-order page (`/{slug}/order/{id}`) stays the place a customer tracks their own.
export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ projectSlug: string }>;
}): Promise<Metadata> {
  const { projectSlug } = await params;
  const project = await getCachedProject(projectSlug);
  return {
    title: project ? `شاشة الطلبات — ${project.name}` : 'المتجر غير متاح',
    robots: { index: false, follow: false },
  };
}

export default async function StatusBoardPage({
  params,
}: {
  params: Promise<{ projectSlug: string }>;
}) {
  const { projectSlug } = await params;
  const project = await getCachedProject(projectSlug);
  if (!project) return <Unavailable kind="store" />;

  return <StatusBoard slug={projectSlug} name={project.name} />;
}
