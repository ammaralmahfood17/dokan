import type { NextRequest } from 'next/server';

/**
 * The customer manifest. The root `/manifest.webmanifest` is the staff app
 * (`start_url: /dashboard`); installing from a menu page used to open the
 * staff login. This one is scoped to the store and starts at its storefront.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ projectSlug: string }> }
) {
  const { projectSlug } = await params;
  const slug = encodeURIComponent(projectSlug);

  return new Response(
    JSON.stringify({
      name: 'دكان — القائمة',
      short_name: 'دكان',
      description: 'قائمة المتجر والطلب من الطاولة',
      id: `/${slug}`,
      start_url: `/${slug}`,
      scope: `/${slug}/`,
      display: 'standalone',
      background_color: '#FAF9F6',
      theme_color: '#1F2320',
      lang: 'ar',
      dir: 'rtl',
      icons: [
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
        { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    }),
    {
      headers: {
        'content-type': 'application/manifest+json',
        'cache-control': 'public, max-age=3600',
      },
    }
  );
}
