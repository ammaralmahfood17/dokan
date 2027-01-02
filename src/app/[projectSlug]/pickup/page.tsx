import type { Metadata } from 'next';
import { getSiteUrl } from '@/lib/site-url';
import { getCachedProject, getMenuData } from '@/lib/storefront-data';
import { Unavailable } from '@/components/menu/unavailable';
import type { Project } from '@/lib/types';
import { MenuClient } from '../menu/[tableSlug]/menu-client';

/**
 * «اطلب للسيارة» (PROD-02b) — the store menu with no table and no QR token. The
 * order is created as a walk-in (`type = walkin`) through the same server-priced,
 * idempotent public order endpoint, then stamped with the phone (required), the
 * plate/description and the payment preference. The customer watches the tracking
 * page and taps «وصلت» when he parks; the counter-pickup meaning of this page is
 * gone (the POS still rings walk-ins at the counter).
 *
 * No `force-static`: unlike a QR scan, this page is reached from the storefront
 * link, and its data reads are the same cached queries the menu uses.
 */
export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ projectSlug: string }>;
}): Promise<Metadata> {
  const { projectSlug } = await params;
  const project = await getCachedProject(projectSlug);
  if (!project) {
    return { title: 'المتجر غير متاح', robots: { index: false, follow: false } };
  }
  const url = `${getSiteUrl()}/${projectSlug}/pickup`;
  const description = `اطلب من ${project.name} واستلم من سيارتك — اضغط «وصلت» ونطلع لك الطلب عند المواقف.`;
  return {
    // absolute: the root template appends «— دكان», which read as «— دكان تجريبي — دكان».
    title: { absolute: `اطلب للسيارة — ${project.name}` },
    description,
    alternates: { canonical: url },
    openGraph: {
      title: `اطلب للسيارة — ${project.name}`,
      description,
      url,
      // 2026-12-31 (T1 #3): a store without a logo got NO og:image at all — the
      // spread dropped the layout's default too, so a shared link was imageless.
      images: [
        project.logo_url
          ? { url: project.logo_url, alt: project.name }
          : { url: `${getSiteUrl()}/og-image.png`, width: 1024, height: 576, alt: project.name },
      ],
    },
  };
}

export default async function PickupPage({
  params,
}: {
  params: Promise<{ projectSlug: string }>;
}) {
  const { projectSlug } = await params;
  const project = await getCachedProject(projectSlug);
  if (!project) return <Unavailable kind="store" />;

  const { categories, products } = await getMenuData(project.id, project.day_end_hour);

  return (
    <MenuClient
      project={project as Project}
      table={null}
      mode="pickup"
      requireToken={false}
      categories={categories}
      products={products}
    />
  );
}
