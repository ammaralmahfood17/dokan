import { unstable_cache } from 'next/cache';
import type { Metadata } from 'next';
import { getPublicProject } from '@/lib/public-project';
import { isUuid } from '@/lib/api/handler';
import { Unavailable } from '@/components/menu/unavailable';
import { OrderStatusClient } from './status-client';

/**
 * صفحة الطلب — the customer's place in the queue, after he leaves the menu.
 *
 * WHY A PAGE AND NOT A COMPONENT STATE. The success screen inside the menu is
 * disposable: close the tab and the order's state is gone, which is the exact
 * gap a hardware pager fills. This route gives the customer something he can
 * return to (and that a push notification can link to) without an account, an
 * app, or a table token in the URL.
 *
 * The shell is rendered per request and the ORDER ITSELF is never read here:
 * every byte about the order comes from /api/public/order-status, which already
 * carries the tenant join, the rate limits and the "status only" contract. No
 * new service-role surface, no cache to invalidate on every kitchen tap.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'صفحة الطلب | دكان',
  // A customer's order page has no business in a search index.
  robots: { index: false, follow: false },
};

/**
 * The project read is cached by slug — the same 60s window the menu uses. The
 * menu page's own helper is a local function there (not exported), so this is a
 * deliberate second wrapper rather than an import that cannot exist.
 */
function getCachedProject(slug: string) {
  return unstable_cache(() => getPublicProject(slug), ['order-project', slug], {
    revalidate: 60,
    tags: [`store-${slug}`],
  })();
}

export default async function OrderStatusPage({
  params,
}: {
  params: Promise<{ projectSlug: string; orderId: string }>;
}) {
  const { projectSlug, orderId } = await params;
  const project = await getCachedProject(projectSlug);

  if (!project) return <Unavailable kind="store" />;

  // A malformed id is CONTENT, not a 404: this repo has already been burned by
  // notFound() inside a static route answering 200 with an empty shell, and a
  // blank screen teaches the customer nothing. The client renders «الطلب غير
  // موجود» and a way back.
  return (
    <OrderStatusClient
      projectSlug={projectSlug}
      orderId={isUuid(orderId) ? orderId : null}
      storeName={project.name}
      currency={project.currency}
    />
  );
}
