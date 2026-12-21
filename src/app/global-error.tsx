'use client';

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="ar" dir="rtl">
      {/* global-error REPLACES the root layout, so it inherits neither the viewport meta nor the
          theme colour from metadata: without these the error page can render zoomed-out and with
          a browser-chrome colour that does not match the product (audit T1 #16). */}
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#F4F5F7" />
      </head>
      <body
        style={{
          // Brand family first, system fallback after: global-error replaces the root layout,
          // so it cannot rely on the /fonts/ files being loaded. The page must render no
          // matter what — a webfont is never worth a blank error screen.
          fontFamily: "'IBM Plex Sans Arabic', system-ui, -apple-system, 'Segoe UI', sans-serif",
          display: 'flex',
          minHeight: '100dvh',
          alignItems: 'center',
          justifyContent: 'center',
          // audit T1 #16: these were cool slate (#F8FAFC/#0F172A) while every token in the
          // product is warm (#F4F5F7/#17191F). global-error replaces the root layout, so it
          // cannot read the tokens - the values are duplicated ON PURPOSE, and they must stay
          // equal to the tokens in globals.css.
          background: '#F4F5F7',
          color: '#17191F',
          padding: 16,
          textAlign: 'center',
        }}
      >
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>
            حدث خطأ غير متوقع
          </h1>
          <p style={{ color: '#6B6F68', fontSize: 14, marginBottom: 16 }}>
            حاول إعادة تحميل الصفحة.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              background: '#B4234A',
              color: '#fff',
              border: 0,
              borderRadius: 8,
              padding: '10px 16px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            إعادة المحاولة
          </button>
        </div>
      </body>
    </html>
  );
}
