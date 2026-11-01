import type { Metadata, Viewport } from 'next';
// TYPE — Noto Sans Arabic (SIL OFL 1.1). Owner decision 2026-10-26, replacing the Thmanyah
// faces. Why that change happened, in one line: the Thmanyah licence forbids subsetting AND
// hosting, so the face had to ship as 158KB of base64 inside a deferred sheet — and that face
// IS the LCP element's font, which put LCP at 2.4-3.0s on a phone. OFL allows both, so the
// typeface is now two subset .woff2 files in public/fonts/ (91,976 bytes, weights 100-900 from
// one variable axis), preloaded below and cached by the browser. History and numbers:
// docs/performance.md, docs/adr/0007-font-delivery.md.
//
// Two rules survived all of it and still apply:
//   1. OFFLINE BUILD. next/font/google fetched from Google at BUILD time and broke CI twice
//      with "Module not found: @vercel/turbopack-next/internal/font/google/font". The files
//      are committed, never fetched at build time.
//   2. NO BUNDLED FONT SHEET. scripts/check-critical-css.mjs fails the build if font data ever
//      returns to the critical path; the @font-face rules live in globals.css and point at
//      /fonts/*.woff2.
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
    default: 'دكان — إدارة المطاعم والمقاهي وقائمة QR',
    template: '%s — دكان',
  },
  description:
    'نظام إدارة مطاعم ومقاهي في البحرين والخليج: قائمة QR للطاولات، طلبات لحظية، شاشة مطبخ ونقطة بيع — بالعربية.',
  // FIX-M-004: Open Graph + Twitter — المشاركة على واتساب/تيليجرام تعرض
  // عنوانًا وصورة بدل رابط أعمى.
  openGraph: {
    type: 'website',
    locale: 'ar_BH',
    url: getSiteUrl(),
    siteName: 'دكان',
    title: 'دكان — إدارة المطاعم والمقاهي وقائمة QR',
    description:
      'نظام إدارة مطاعم ومقاهي في البحرين والخليج: قائمة QR للطاولات، طلبات لحظية، شاشة مطبخ ونقطة بيع.',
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
    title: 'دكان — إدارة المطاعم والمقاهي وقائمة QR',
    description:
      'نظام إدارة مطاعم ومقاهي في البحرين والخليج: قائمة QR للطاولات، طلبات لحظية، شاشة مطبخ ونقطة بيع.',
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
         from /fonts/ (see the @font-face block in globals.css), so no variable class is needed. */
    >
      <head>
        {/* Arabic face, preloaded: the LCP element on every screen is a heading set in it.
            One variable file carries every weight the design system uses (100-900), so no
            weight in the CSS resolves to a face that does not exist. The Latin range is not
            preloaded; unicode-range fetches it only when a Latin glyph is used.
            crossOrigin is required: fonts are always fetched in CORS mode. */}
        <link
          rel="preload"
          href="/fonts/noto-sans-arabic-arabic-30c151ad.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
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
          // a system font instead of the brand face. Single-family decision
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
