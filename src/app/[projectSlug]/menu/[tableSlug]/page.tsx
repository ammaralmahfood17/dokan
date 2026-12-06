import { unstable_cache } from 'next/cache';
import type { Metadata } from 'next';
import { createAnonClient } from '@/lib/supabase/anon';
import { getSiteUrl } from '@/lib/site-url';
import { getPublicProject } from '@/lib/public-project';
import { MenuClient } from './menu-client';
import { Unavailable } from '@/components/menu/unavailable';
import type { Category, Product, ProductOptionGroup, Project, Table } from '@/lib/types';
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
/**
 * The project read used to be the only uncached query on this page — one PostgREST round trip
 * (~150 ms floor, see references/perf-round-trip-floor.md) on every QR scan. Cached by slug,
 * same 60 s window as the menu data it gates.
 */
function getCachedProject(slug: string) {
  return unstable_cache(() => getPublicProject(slug), ['menu-project', slug], {
    revalidate: 60,
    // H8: same tag as the storefront read — this is the entry that decides whether the menu
    // answers 200 or the «store unavailable» page, so an archive must be able to purge it.
    tags: [`store-${slug}`],
  })();
}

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

// H8: the cache key used to include `tableId`, so every table of one store kept its own copy
// of the SAME catalogue — N copies invalidated N times, and a menu edit purged one key. The
// data does not depend on the table, so the id is gone from the key.
async function getMenuData(projectId: string) {
  return unstable_cache(
    async () => {
      const supabase = createAnonClient();
      const [{ data: categories }, { data: products }] = await Promise.all([
        supabase
          .from('categories')
          .select('id, name, sort_order, is_active')
          .eq('project_id', projectId)
          .eq('is_active', true)
          .order('sort_order', { ascending: true }),
        // UX-6 (0011): sold-out items are fetched too and rendered greyed-out
        // with a «غير متوفر» badge instead of vanishing from the menu. Order
        // safety is server-side: createSecureOrder rejects unavailable items.
        // Explicit columns, never `*`: `anon` holds a table-level SELECT, so a
        // future internal column (a cost price, a supplier note) would ship to
        // every customer the day it is added. These are the fields the menu
        // renders — stock and is_available are required (sold-out badge, qty cap).
        supabase
          .from('products')
          .select(
            'id, project_id, category_id, name, name_en, description, price, image_url, is_available, stock, sort_order, created_at, show_new_badge, option_groups(id, product_id, name, name_en, min_select, max_select, sort_order, option_choices(id, group_id, name, name_en, price, is_available, sort_order))'
          )
          .eq('project_id', projectId)
          .order('is_available', { ascending: false })
          .order('sort_order'),
      ]);
      return {
        categories: (categories ?? []) as Category[],
        products: (products ?? []) as (Product & { option_groups: ProductOptionGroup[] })[],
      };
    },
    ['menu-data', projectId],
    { revalidate: 60, tags: [`menu-${projectId}`] }
  )();
}

// D3 (owner decision 2026-10-06): the rendered HTML must not depend on the table token. The route
// never reads `searchParams`; the token is read by the CLIENT from its own URL and enforced
// server-side by /api/public/order, which is the security boundary. Data reads stay cached
// (`unstable_cache` + the `menu-${projectId}` tag), so edits still show up immediately.
//
// F-18 (2026-10-18): this is the ONE page that stays `force-static` — every QR scan is served from
// the CDN. The strict nonce policy needs a per-request render (measured: +0.6-0.9 s on the QR
// flow), so src/lib/csp.ts gives exactly this path the static policy and src/proxy.ts skips the
// nonce. This works because the statically/dynamically decision lives per ROUTE: a nested
// `force-static` under a `force-dynamic` ROOT throws "Dynamic server usage" (that is how the
// menu 500'd on 2026-10-18 — see the commit trail), so the root layout sets neither.
//
// `force-static` is also what keeps the table token out of the render: the route ignores the
// query entirely, so `?k=` never reaches the Flight payload. The client reads the token from its
// own URL (query on sheets printed before 2026-10-18, fragment on newer ones) and
// /api/public/order enforces it.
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
  const title = `${project.name} — القائمة`;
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
      ...(project.logo_url ? { images: [{ url: project.logo_url, alt: project.name }] } : {}),
    },
    // Same inheritance, one tag family over: without this a shared menu link showed the generic
    // platform card on X/Twitter even though og:* was correct (measured 2026-11-01).
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      ...(project.logo_url ? { images: [project.logo_url] } : {}),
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

  if (!table) return <Unavailable kind="table" />;

  // D3: the token is NOT resolved here any more - resolving it would make the render depend on the
  // request. The client reads it from the URL and the order endpoint enforces it. What the page
  // passes down is only the rollout flag, which is constant for every visitor:
  const requireToken = isTableTokenRequired();

  // M5: cached + project-tagged — see getMenuData above.
  const { categories, products } = await getMenuData(project.id);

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
