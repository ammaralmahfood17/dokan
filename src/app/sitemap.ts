import type { MetadataRoute } from 'next';
import { createAnonClient } from '@/lib/supabase/anon';
import { getSiteUrl } from '@/lib/site-url';

/** Rebuilt hourly; a new store appears without a redeploy. */
export const revalidate = 3600;

/**
 * sitemap.xml — static routes PLUS every active storefront.
 *
 * The storefront (`/{store}`) is a café's Google entry point; leaving it out
 * meant the one free acquisition channel was never submitted. Read through the
 * anon client (RLS: active projects only) and fail soft: a sitemap without
 * stores is still better than a 500.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();
  const staticRoutes = ['', '/register', '/login', '/terms', '/privacy'];

  let stores: { slug: string; created_at: string | null }[] = [];
  try {
    const supabase = createAnonClient();
    const { data } = await supabase
      .from('projects')
      .select('slug, created_at')
      .eq('is_active', true)
      .limit(500);
    stores = data ?? [];
  } catch {
    stores = [];
  }

  return [
    ...staticRoutes.map((route) => ({
      url: `${siteUrl}${route}`,
      lastModified: new Date(),
      changeFrequency: route === '' ? ('weekly' as const) : ('monthly' as const),
      priority: route === '' ? 1.0 : 0.6,
    })),
    ...stores.map((store) => ({
      url: `${siteUrl}/${store.slug}`,
      lastModified: store.created_at ? new Date(store.created_at) : new Date(),
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    })),
  ];
}