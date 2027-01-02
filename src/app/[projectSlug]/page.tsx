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

import { Num } from '@/components/ui/money';
import { signTableSession } from '@/lib/table-link-token';
import { langOfText } from '@/lib/i18n';

/**
 * Prerendered + CDN-served (2026-12-22). This page used to render per request for the CSP nonce
 * (F-7), but both of its reads are already `unstable_cache`-wrapped and tagged, so the render was
 * pure CPU: measured live `x-vercel-cache: MISS` on every hit at 0.49-1.45s. The storefront is
 * public and has no request-dependent content, so it follows the store menu: `force-static` +
 * the static CSP for this path (src/lib/csp.ts), purged by the same `menu-<id>`/`store-<slug>`
 * tags when a merchant edits anything.
 */
export const dynamic = 'force-static';
export const revalidate = 60;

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
      // 2026-12-31 (T1 #3): a store without a logo got NO og:image at all — the
      // spread dropped the layout's default too, so a shared link was imageless.
      images: [
        project.logo_url
          ? { url: project.logo_url, alt: project.name }
          : { url: `${getSiteUrl()}/og-image.png`, width: 1024, height: 576, alt: project.name },
      ],
    },
    // 2026-11-01: `twitter` is its OWN tag family, so the layout's generic card used to win over a
    // store-specific og:* — a shared store link previewed as the platform. Mirror og: here.
    twitter: {
      card: 'summary_large_image',
      title: project.name,
      description,
      images: [project.logo_url ?? `${getSiteUrl()}/og-image.png`],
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

        {/* Latin store names are read with an Arabic voice unless the element says otherwise
            (the menu header already sets it). */}
        <h1
          lang={langOfText(project.name)}
          className="mt-5 text-h2 font-bold text-[var(--color-text)]"
        >
          {project.name}
        </h1>
        <p className="mt-2 text-small text-[var(--color-text-secondary)]">قائمة طعام ومشروبات</p>

        {firstTable ? (
          <>
            {/* A numbered grid instead of 31 identical rows, and every link carries a
                two-hour signed table token — these links used to promise an order and then
                refuse it in the cart because the QR token was missing (critique 2027-01-02,
                F2/F3/F23). The permanent QR credential still never leaves the database.

                OWNER DECISION (2027-01-02): keep it open — no proof-of-seat, no staff
                confirmation step. A one-person shop (cashier cooks and serves) cannot take
                another tap, and speed is the product. Remote ordering already exists on the
                pickup path; if abuse ever shows up, shorten the token TTL — do not add a
                confirm step to the counter. */}
            <h2 className="mt-8 text-h3 font-semibold text-[var(--color-text)]">اطلب من طاولتك</h2>
            <p className="mt-1 text-caption text-[var(--color-text-secondary)]">
              اضغط رقم طاولتك — تفتح لك القائمة وتقدر ترسل طلبك على طول.
            </p>
            <ul className="mt-4 grid w-full grid-cols-4 gap-2 sm:grid-cols-5">
              {activeTables.map((table) => (
                <li key={table.id}>
                  <Link
                    href={`/${projectSlug}/menu/${table.slug}#k=${signTableSession(table.id, project.id, projectSlug)}`}
                    aria-label={`طاولة ${table.number}`}
                    className="flex min-h-12 items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-body font-bold tabular-nums text-[var(--color-text)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
                  >
                    <Num>{table.number}</Num>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-caption text-[var(--color-text-secondary)]">
              أو امسح رمز QR الموجود على طاولتك.
            </p>
          </>
        ) : null}

        <Link
          href={`/${projectSlug}/pickup`}
          className={`btn btn-lg w-full ${firstTable ? 'btn-secondary mt-2' : 'btn-primary mt-8'}`}
        >
          اطلب للسيارة
        </Link>
      </div>

      <div className="mt-auto pt-12">
        <DokanCredit />
      </div>
    </main>
  );
}
