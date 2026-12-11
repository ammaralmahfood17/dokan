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
        <meta name="theme-color" content="#f8f8f8" />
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
          // global-error replaces the root layout, so it cannot read the tokens: the values
          // are duplicated ON PURPOSE and must stay equal to globals.css (v3.1: canvas #f8f8f8,
          // text #004d5b).
          background: '#f8f8f8',
          color: '#004d5b',
          padding: 16,
          textAlign: 'center',
        }}
      >
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>
            حدث خطأ غير متوقع
          </h1>
          <p style={{ color: '#40606A', fontSize: 14, marginBottom: 16 }}>
            حاول إعادة تحميل الصفحة.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              background: '#004d5b',
              color: '#fff',
              border: 0,
              borderRadius: 8,
              padding: '10px 16px',
              fontWeight: 700,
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
