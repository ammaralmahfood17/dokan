import { unstable_cache } from 'next/cache';
import type { Metadata } from 'next';
import { createAnonClient } from '@/lib/supabase/anon';
import { getSiteUrl } from '@/lib/site-url';
import { getCachedProject, getMenuData } from '@/lib/storefront-data';
import { MenuClient } from './menu-client';
import { Unavailable } from '@/components/menu/unavailable';
import type { Project, Table } from '@/lib/types';
import { buildRestaurantJsonLd, serializeJsonLd } from '@/lib/jsonld';
import { isTableTokenRequired } from '@/lib/public-write-guard';

// The page renders per request (F-18): the root layout is `force-dynamic`, and a nested
// `force-static` makes Next throw "Dynamic server usage" on every request. Data reads below are
// `unstable_cache`, project-tagged, purged on edit, so the database is not hit per scan.

// M5: on-demand invalidation. Product/category edits call
// /api/revalidate-menu, which revalidateTag()s `menu-${projectId}`. The menu
// queries below are cached under that project-scoped tag, so an edit shows on
// the live QR menu immediately instead of waiting up to 60s (or longer with
// SWR). Wrapped in a function so the tag can be project-scoped (unstable_cache
// options are evaluated per call).
/**
 * F-5: does this table exist? generateMetadata needs the answer to decide between "a real menu"
 * and "a slug nobody printed", and the page body already resolves it — but the body cannot tell
 * metadata anything. Cached under the menu tag so an added/deactivated table shows up at once.
 */
async function getMenuTable(projectId: string, tableSlug: string) {
  return unstable_cache(
    async () => {
      const { data } = await createAnonClient()
        .from('tables')
        .select('id, number, slug, is_active, project_id')
        .eq('project_id', projectId)
        .eq('slug', tableSlug)
        .eq('is_active', true)
        .maybeSingle();
      return data;
    },
    ['menu-table', projectId, tableSlug],
    { revalidate: 60, tags: [`menu-${projectId}`] }
  )();
}

// D3 (owner decision 2026-10-06): the rendered HTML must not depend on the table token. The route
// never reads `searchParams`; the token is read by the CLIENT from its own URL and enforced
// server-side by /api/public/order, which is the security boundary. Data reads stay cached
// (`unstable_cache` + the `menu-${projectId}` tag), so edits still show up immediately.
//
// F-7 (2026-12-08): this page rendered per request with a nonce — one React render per QR scan.
// Reversed 2026-12-21: Vercel Hobby Active CPU hit 100% (4.07h/4h) and this route was the second
// largest consumer (41 calls / ~3.5 s CPU in a 30-minute midnight window, ~85 ms each).
// F-18 is back: `force-static` + `revalidate = 60` so the CDN serves every scan, and
// src/lib/csp.ts gives exactly this path the static policy (`'unsafe-inline'` for scripts here
// only) while every other page keeps its nonce. src/proxy.ts skips the nonce for this path.
// Data reads stay cached (`unstable_cache` + the `menu-${projectId}` tag) and edits still call
// /api/revalidate-menu, so changes show up immediately.
//
// The table token still never enters the render: the route ignores `searchParams`; the client
// reads it from its own URL (query on sheets printed before 2026-10-18, fragment on newer ones)
// and /api/public/order enforces it.
export const dynamic = 'force-static';
export const revalidate = 60;

// A2/UX-report: every public menu served under 3 hostnames had no canonical —
// search engines saw duplicates. Store name also becomes the tab/OG title.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ projectSlug: string; tableSlug: string }>;
}): Promise<Metadata> {
  const { projectSlug, tableSlug } = await params;
  const project = await getCachedProject(projectSlug);
  if (!project) {
    return { title: 'القائمة', robots: { index: false, follow: false } };
  }

  const table = await getMenuTable(project.id, tableSlug);
  // absolute: the root template appends «— دكان», and the demo store is called «دكان
  // تجريبي» — the tab read «دكان تجريبي — القائمة — دكان» (critique 2027-01-02, F22).
  const title = { absolute: `${project.name} — القائمة` };
  // F-5: an unknown table slug answered 200 with a SELF-referential canonical and no noindex —
  // a textbook soft-404 that Google may index as a menu that does not exist. The response stays
  // 200 (a page with a real message beats a blank shell), so the SEO half is closed here:
  // noindex + canonical pointing at the STORE.
  if (!table) {
    return {
      title,
      robots: { index: false, follow: true },
      alternates: { canonical: `${getSiteUrl()}/${projectSlug}` },
    };
  }

  const url = `${getSiteUrl()}/${projectSlug}/menu/${tableSlug}`;
  const description = `قائمة ${project.name} — امسح رمز الطاولة واطلب مباشرة.`;
  return {
    title,
    description,
    alternates: { canonical: url },
    // F-14: this page inherited the homepage's og:url/og:title, so sharing a menu link showed
    // the platform's card instead of the store's.
    openGraph: {
      title,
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
    // Same inheritance, one tag family over: without this a shared menu link showed the generic
    // platform card on X/Twitter even though og:* was correct (measured 2026-11-01).
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [project.logo_url ?? `${getSiteUrl()}/og-image.png`],
    },
  };
}

export default async function PublicMenuPage({
  params,
}: {
  params: Promise<{ projectSlug: string; tableSlug: string }>;
}) {
  const { projectSlug, tableSlug } = await params;

  const project = await getCachedProject(projectSlug);
  // Rendered, not `notFound()`: the designed "unavailable" state is more useful than the generic
  // 404. See src/components/menu/unavailable.tsx.
  if (!project) return <Unavailable kind="store" />;

  // Resolve active table inside project — cached (same helper generateMetadata uses),
  // so a cold render does not add an extra PostgREST round trip per scan.
  const table = await getMenuTable(project.id, tableSlug);

  if (!table) return <Unavailable kind="table" storeHref={`/${projectSlug}`} />;

  // D3: the token is NOT resolved here any more - resolving it would make the render depend on the
  // request. The client reads it from the URL and the order endpoint enforces it. What the page
  // passes down is only the rollout flag, which is constant for every visitor:
  const requireToken = isTableTokenRequired();

  // M5: cached + project-tagged — see getMenuData above.
  const { categories, products } = await getMenuData(project.id, project.day_end_hour);

  return (
    <>
      {/* audit T1 #5: a real JSON-LD body. The old `jsonLd` PROP is not a React DOM API - React 19
          renders it as the attribute jsonLd="[object Object]" (its own warning, captured by
          src/lib/jsonld.test.ts: "React does not recognize the `jsonLd` prop on a DOM element"), so
          the page carried no structured data at all. This is the ONE legitimate
          dangerouslySetInnerHTML in this codebase: the payload is JSON.stringify'd from server-side
          values, never user HTML. Do not add a second one. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(
            buildRestaurantJsonLd({
              name: project.name,
              url: `${getSiteUrl()}/${projectSlug}`,
              image: project.logo_url,
            })
          ),
        }}
      />
      <MenuClient
        project={project as Project}
        table={table as Table}
        requireToken={requireToken}
        categories={categories}
        products={products}
      />
    </>
  );
}
