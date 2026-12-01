import { unstable_cache } from 'next/cache';
import Link from 'next/link';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getPublicProject } from '@/lib/public-project';
import { getSiteUrl } from '@/lib/site-url';
import { DokanCredit } from '@/components/brand/dokan-credit';
import { createAnonClient } from '@/lib/supabase/anon';
import { Unavailable } from '@/components/menu/unavailable';

/** F-18: rendered per request so the proxy's CSP nonce reaches this page. */
export const dynamic = 'force-dynamic';

/**
 * P1 (audit 2026-10-10) — the storefront root was the ONE public route with no cache wrapper.
 * Measured live: `x-vercel-cache: MISS` on every hit with TTFB 1.55-1.99s, while the sibling menu
 * route (whose reads go through unstable_cache) served from cache in 0.37s. Under the App Router a
 * route whose only data access is uncached renders per request, so every QR-scanning customer paid
 * a full server render for a page that changes when a merchant renames their store.
 *
 * Both reads now go through unstable_cache (60s), mirroring the menu route:
 *   * the tables read carries the SAME `menu-${projectId}` tag the dashboard's write path purges
 *     via /api/revalidate-menu, so adding or deactivating a table shows up immediately;
 *   * the project read is keyed by slug — its tag cannot be project-scoped (the id is what we are
 *     resolving), and the 60s window is enough for a name/logo/colour edit.
 */
const getCachedPublicProject = (slug: string) =>
  unstable_cache(() => getPublicProject(slug), ['storefront-project', slug], {
    revalidate: 60,
    // H8 (audit 2026-11-30): without a tag, archiving/deactivating a store could not purge this
    // entry at all — `revalidateTag('menu-<id>')` only reaches caches that carry the tag. The
    // super-admin routes now purge both tags by slug.
    tags: [`store-${slug}`],
  })();

function getStorefrontTables(projectId: string) {
  return unstable_cache(
    async () => {
      const { data } = await createAnonClient()
        .from('tables')
        .select('id, number, slug')
        .eq('project_id', projectId)
        .eq('is_active', true)
        .order('number');
      return data ?? [];
    },
    ['storefront-tables', projectId],
    { revalidate: 60, tags: [`menu-${projectId}`] }
  )();
}

/**
 * F-18: this route is rendered per request (the root layout is `force-dynamic`) so the
 * proxy can stamp a CSP nonce on its scripts. It used to be `force-static` so the CDN could
 * cache the HTML; that is the trade taken to drop `'unsafe-inline'`. The data reads below are
 * still `unstable_cache` (60s, menu-tagged), so the per-request cost is the render, not the DB.
 *
 * The page is token-free (no cookies, no searchParams), which is why a per-request render is
 * safe here: nothing user-specific enters the HTML beyond the store's own public data.
 */

export async function generateMetadata({
  params,
}: {
  params: Promise<{ projectSlug: string }>;
}): Promise<Metadata> {
  const { projectSlug } = await params;
  const project = await getPublicProject(projectSlug);
  // F-5: an unknown slug renders the graceful <Unavailable> UI (HTTP 200) rather than a bare
  // 404 — a page with a real message beats a blank shell — so without this the page was
  // indexable AS a store page. noindex is the SEO half of the fix.
  if (!project) {
    return { title: 'المتجر غير متاح', robots: { index: false, follow: false } };
  }

  const url = `${getSiteUrl()}/${projectSlug}`;
  const description = `تصفح قائمة ${project.name} واطلب من طاولتك على دكان.`;
  return {
    title: project.name,
    description,
    alternates: { canonical: url },
    // F-14: the storefront is the page a merchant SHARES, and it had no og:image at all —
    // the share card fell back to the platform's. Absolute URL via metadataBase.
    openGraph: {
      title: project.name,
      description,
      url,
      ...(project.logo_url ? { images: [{ url: project.logo_url, alt: project.name }] } : {}),
    },
    // 2026-11-01: `twitter` is its OWN tag family, so the layout's generic card used to win over a
    // store-specific og:* — a shared store link previewed as the platform. Mirror og: here.
    twitter: {
      card: 'summary_large_image',
      title: project.name,
      description,
      ...(project.logo_url ? { images: [project.logo_url] } : {}),
    },
  };
}

export default async function StorefrontPage({
  params,
}: {
  params: Promise<{ projectSlug: string }>;
}) {
  const { projectSlug } = await params;

  const project = await getCachedPublicProject(projectSlug);
  if (!project) {
    // v2.0: an unknown or archived slug is a real 404. A suspended subscription
    // (project row still active, availability RPC says no) keeps the designed
    // «غير متاح» screen — the customer scanned a real QR and needs a way out.
    const { data: row } = await createAnonClient()
      .from('projects')
      .select('id, is_active')
      .eq('slug', projectSlug)
      .maybeSingle();
    if (!row || !row.is_active) notFound();
    return <Unavailable kind="store" />;
  }

  const activeTables = await getStorefrontTables(project.id);
  const firstTable = activeTables[0];

  return (
    <main
      dir="rtl"
      className="storefront flex min-h-dvh flex-col items-center justify-center bg-[var(--color-bg)] px-6 py-16"
    >
      <div className="flex w-full max-w-[400px] flex-col items-center text-center">
        {project.logo_url ? (
          <Image
            src={project.logo_url}
            alt={project.name}
            width={72}
            height={72}
            className="h-[72px] w-[72px] rounded-[var(--radius-xl)] border border-[var(--color-border)] object-cover"
          />
        ) : (
          <span className="flex h-[72px] w-[72px] items-center justify-center rounded-[var(--radius-xl)] bg-[var(--color-ink)] text-2xl font-bold text-white">
            {project.name.charAt(0)}
          </span>
        )}

        <h1 className="mt-5 text-h2 font-bold text-[var(--color-text)]">{project.name}</h1>
        <p className="mt-2 text-small text-[var(--color-text-secondary)]">قائمة طعام ومشروبات</p>

        {firstTable ? (
          <>
            <Link
              href={`/${projectSlug}/menu/${firstTable.slug}`}
              className="btn btn-primary btn-lg mt-8 w-full"
            >
              تصفح القائمة
            </Link>

            <details className="mt-3 w-full text-start">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-1 rounded-[var(--radius-md)] text-small font-semibold text-[var(--color-accent)]">
                أنا جالس على طاولة
              </summary>
              <ul className="mt-2 overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]">
                {activeTables.map((table) => (
                  <li key={table.id} className="border-b border-[var(--color-border)] last:border-b-0">
                    <Link
                      href={`/${projectSlug}/menu/${table.slug}`}
                      className="flex min-h-12 items-center justify-between px-4 text-small hover:bg-[var(--color-hover)]"
                    >
                      <span>طاولة {table.number}</span>
                      <span aria-hidden="true" className="text-[var(--color-text-secondary)]">
                        ←
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          </>
        ) : (
          <p className="mt-8 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-small text-[var(--color-text-secondary)]">
            القائمة غير متاحة حاليًا — اسأل موظف المطعم للمساعدة
          </p>
        )}
      </div>

      <div className="mt-auto pt-12">
        <DokanCredit />
      </div>
    </main>
  );
}
