import type { Metadata, Viewport } from 'next';
// خط ثمانية (Thmanyah Typeface) — the faces live INLINE in public/thmanyah.css as data: URIs.
// Two reasons, both load-bearing:
//   1. LICENCE. The Thmanyah licence permits embedding the font in a website/app only as part
//      of a compiled product, and forbids hosting it or making it available as a font file at
//      any URL. A plain `url('/fonts/x.woff2')` would break that; a data: URI does not.
//   2. OFFLINE BUILD. next/font/google fetched from Google at BUILD time and broke CI twice
//      with "Module not found: @vercel/turbopack-next/internal/font/google/font" — a build
//      failure caused by something no file in this repo controls.
// Cost, measured: ~315KB of base64 (three weights of one family; the licence forbids
// subsetting). Was ~425KB until the owner unified the product on "thmanyah sans" and
// the two serif faces were dropped (2026-10-07). It is content-hashed and
// immutable-cached, so it is paid once per user.
// Rebuild: node scripts/build-thmanyah-fonts.mjs "<thmanyah typeface dir>"
//
// DELIVERY (2026-10-16, frontend audit F-1): this sheet is NOT imported any more. As an import
// it became a render-blocking bundled stylesheet — 231KB brotli on every route, arriving at
// 2.6s on Slow-4G and 10.5-12.2s on Slow-3G, which WAS the first paint (measured: FCP 3.3s/4G,
// 11.1-12.8s/3G). It is now served from public/ and attached after first paint, which is the
// only licence-safe lever: the base64 embedding is untouched, only its arrival moved.
// scripts/check-critical-css.mjs fails the build if it ever returns to the critical path.
import { Toaster } from 'sonner';
import { ServiceWorkerRegister } from '@/components/service-worker-register';
import { WebVitals } from '@/components/web-vitals';
import { getSiteUrl } from '@/lib/site-url';
// D15: install-to-homescreen prompt (beforeinstallprompt on Android/Chrome).
import { InstallPrompt } from '@/components/ui/install-prompt';
import './globals.css';

/*
 * F-18: rendering is decided per ROUTE, not here. A page that carries the CSP nonce must be
 * dynamic; the cached customer menu must stay static. A root-level `force-dynamic` would make
 * that impossible (Next throws "Dynamic server usage" for a nested force-static page), so each
 * page (or its segment layout) declares `dynamic = 'force-dynamic'` itself, and
 * scripts/check-route-rendering.mjs fails the build if a page that needs a nonce is prerendered.
 */

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseOrigin = supabaseUrl ? new URL(supabaseUrl).origin : '';

export const metadata: Metadata = {
  // A2: canonical base — relative metadata URLs (og image, canonical) resolve
  // against the site origin instead of leaking to vercel.app/www mirrors.
  metadataBase: new URL(getSiteUrl()),
  alternates: { canonical: '/' },
  title: {
    default: 'دكان — منصة إدارة المطاعم',
    template: '%s — دكان',
  },
  description: 'منصة سحابية لإدارة المطاعم والمقاهي في الخليج',
  // FIX-M-004: Open Graph + Twitter — المشاركة على واتساب/تيليجرام تعرض
  // عنوانًا وصورة بدل رابط أعمى.
  openGraph: {
    type: 'website',
    locale: 'ar_BH',
    url: getSiteUrl(),
    siteName: 'دكان',
    title: 'دكان — منصة إدارة المطاعم',
    description: 'منصة سحابية لإدارة المطاعم والمقاهي في الخليج',
    images: [
      {
        url: '/og-image.png',
        width: 1024,
        height: 576,
        alt: 'دكان — منصة إدارة المطاعم',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'دكان — منصة إدارة المطاعم',
    description: 'منصة سحابية لإدارة المطاعم والمقاهي في الخليج',
    images: ['/og-image.png'],
  },
  icons: [
    { rel: 'icon', url: '/favicon.ico', sizes: '32x32' },
    { rel: 'icon', url: '/icon.svg', type: 'image/svg+xml' },
  ],
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: 'دكان',
    statusBarStyle: 'default',
  },
  other: { 'mobile-web-app-capable': 'yes' },
};

/**
 * iOS launch images. iOS matches these by device metrics, not by "nearest size", so
 * each entry is one physical device family. Only these four exist as artwork; an
 * unmatched device simply gets no splash image, which is the correct failure mode.
 */
const SPLASH_SCREENS = [
  // 375x812 @3x — iPhone X / XS / 11 Pro / 12–13 mini
  { file: '1125x2436.png', media: '(device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3)' },
  // 414x896 @3x — iPhone XS Max / XR / 11 Pro Max
  { file: '1242x2688.png', media: '(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 3)' },
  // 834x1194 @2x — iPad Pro 11"
  { file: '1668x2388.png', media: '(device-width: 834px) and (device-height: 1194px) and (-webkit-device-pixel-ratio: 2)' },
  // 1024x1366 @2x — iPad Pro 12.9"
  { file: '2048x2732.png', media: '(device-width: 1024px) and (device-height: 1366px) and (-webkit-device-pixel-ratio: 2)' },
];

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // FIX-R-001: تفعيل safe areas على iPhone مع notch (env(safe-area-inset-*))
  viewportFit: 'cover',
  themeColor: '#FAF9F6',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="ar"
      dir="rtl"
      suppressHydrationWarning
      /* The family is applied through --font-sans (globals.css); the @font-face rules arrive
         with the deferred /thmanyah.css sheet, so no variable class is needed. */
    >
      <head>
        {/* Thmanyah faces, OUT of the critical path (audit F-1). media="print" makes the browser
            fetch it without blocking paint; src/instrumentation-client.ts flips it to "all" before
            hydration (React cannot serialize an `onload` attribute, and an inline one fails tsc).
            The noscript twin keeps a JS-less visitor on the shipped typeface.
            Do not turn this back into an import: scripts/check-critical-css.mjs fails the build
            when a bundled stylesheet carries data:font. */}
        {/* The sheet is 159KB compressed and `media="print"` makes the browser fetch it at the
            LOWEST priority, so it landed ~2.2s in and the hero heading repainted in the product
            font at 2.66s - that repaint WAS the LCP (field p75 2862ms on /). fetchPriority raises
            the request without making it render-blocking: FCP stays where F-1 put it, and the
            sheet is cached by the time instrumentation flips `media` to all.
            (A <link rel="preload" as="style"> is not usable here: React/Next copies the media
            attribute from the stylesheet link onto the preload, and a print-media preload is never
            fetched for a screen render - verified in the built HTML.) */}
        {/* The sheet is 159KB compressed. `media="print"` keeps it out of the render path (F-1)
            but the browser then fetches it at the LOWEST priority: it landed ~2.2s in and the hero
            heading repainted in the product font at 2.66s, and that repaint WAS the LCP (field p75
            2862ms on /). A `<link rel="preload" as="style">` is the fix, but React copies the media
            attribute from a sibling stylesheet link onto its auto-preload - so the applying link is
            created by instrumentation-client instead, from the bytes this preload already fetched.
            Verified in the built HTML: one preload, no media attribute. */}
        <link rel="preload" href="/thmanyah.css" as="style" />
        <noscript>
          {/* eslint-disable-next-line @next/next/no-css-tags -- deliberate: the no-JS twin of the deferred sheet. */}
          <link rel="stylesheet" href="/thmanyah.css" />
        </noscript>
        {/* Supabase: early connect */}
        {supabaseUrl && (
          <>
            <link rel="preconnect" href={supabaseOrigin} />
            <link rel="dns-prefetch" href={supabaseOrigin} />
          </>
        )}
        {/* iOS touch icon. A dedicated opaque 180x180 — the old href pointed at the 512
            maskable, so iOS downscaled a launcher icon whose safe-zone padding made the
            mark read smaller than intended. */}
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
        {/* iOS launch images. iOS picks a startup image by matching a media query against the
            device; an UNQUALIFIED link — which is what used to be here, one file with no
            media — is ignored by every device whose resolution it does not match exactly,
            i.e. all of them but one (1242x2688 is the iPhone XS Max). One link per
            resolution, each with its dark sibling, is the only shape that ever applies. */}
        {SPLASH_SCREENS.flatMap((s) => [
          <link
            key={`light-${s.file}`}
            rel="apple-touch-startup-image"
            href={`/splash/light-${s.file}`}
            media={`${s.media} and (prefers-color-scheme: light)`}
          />,
          <link
            key={`dark-${s.file}`}
            rel="apple-touch-startup-image"
            href={`/splash/dark-${s.file}`}
            media={`${s.media} and (prefers-color-scheme: dark)`}
          />,
        ])}
        {/* NOTE: no <link rel="prefetch" as="document"> for the dashboard routes here.
            These were four full HTML/RSC fetches fired for EVERY visitor — including an
            anonymous customer who just scanned a QR code on mobile data, for whom the
            merchant's /dashboard, /dashboard/kitchen, /dashboard/pos and /login are
            pure waste. A signed-in merchant still gets them warmed: the nav renders
            <Link>s to those routes, and Next prefetches those on viewport/hover. */}
      </head>
      <body>
        {/* D5: skip-to-content — keyboard users jump straight past the
            nav/chrome to the page content (visually hidden until focused). */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:start-4 focus:z-[var(--z-skip-link)] focus:rounded-[var(--radius-md)] focus:bg-[var(--color-primary)] focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white"
        >
          تخطي إلى المحتوى
        </a>
        <div id="main-content">
          {children}
        </div>
        {/* actionButtonStyle: sonner's default action button renders ~24px tall, which
            is under the 44px touch contract on a phone — and this specific action
            ("إعادة تحميل") appears after EVERY deploy, i.e. on the merchant's device. */}
        <Toaster
          position="top-center"
          /* top-center used to sit ON the sticky headers: the menu's brand row and
             the dashboard top bar. 68px clears a 57px header plus its border. */
          offset={84}
          mobileOffset={84}
          richColors
          dir="rtl"
          // Sonner ships its own system-font stack and injects it inline on the
          // toast subtree, so toasts were the ONE piece of UI still rendering in
          // a system font instead of thmanyah sans. Single-family decision
          // (2026-10-07): give them the same family as the rest of the product.
          style={{ fontFamily: 'var(--font-sans)' }}
          toastOptions={{
            actionButtonStyle: { minHeight: '44px' },
            classNames: { toast: 'font-sans' },
          }}
        />
        <ServiceWorkerRegister />
        <WebVitals />
        <InstallPrompt />
      </body>
    </html>
  );
}
