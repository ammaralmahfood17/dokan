import Link from 'next/link';
import {
  QrCode,
  ChefHat,
  Smartphone,
  Store,
  MessageCircle,
  ArrowLeft,
  Check,
} from 'lucide-react';
import { SUPPORT_WHATSAPP_URL, SIGNUP_WHATSAPP_URL } from '@/lib/support';
import { serializeJsonLd } from '@/lib/jsonld';
import { getSiteUrl } from '@/lib/site-url';
import { Num } from '@/components/ui/money';
import { DokanMark } from '@/components/brand/dokan-mark';

/** A real, publicly readable menu. Browse-only (a table token is required to order). */
const DEMO_MENU = '/estikana/menu/table-1';

/** Static marketing page — prerendered at build and revalidated hourly (ISR). It has no
 *  user input or dynamic data, so it needs neither the per-request CSP nonce nor a cold
 *  server round-trip; the edge serves the cached HTML. src/lib/csp.ts gives `/` the static
 *  policy (same as the cached customer menu). */
export const revalidate = 3600;

const COPYRIGHT_YEAR = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  timeZone: 'Asia/Bahrain',
}).format(new Date());

const STEPS = [
  { title: 'أنشئ متجرك', body: 'اسم المتجر ورابط القائمة، في دقيقة.' },
  { title: 'أضف منتجاتك', body: 'الأصناف والأسعار والصور، أو ابدأ بمنتجات جاهزة.' },
  { title: 'استقبل الطلبات', body: 'اطبع QR للطاولات، وتابع الطلبات لحظيًا.' },
];

const FEATURES = [
  {
    icon: QrCode,
    title: 'QR للطاولات',
    body: 'كل طاولة لها رمز ورابط خاص. العميل يمسح ويطلب خلال ثوانٍ، بلا تطبيق.',
  },
  {
    icon: ChefHat,
    title: 'طلبات لحظية وشاشة مطبخ',
    body: 'الطلب يظهر في المطبخ فور وصوله، مع تنبيه صوتي وحالة واضحة لكل تذكرة.',
  },
  {
    icon: Smartphone,
    title: 'تطبيق قابل للتثبيت',
    body: 'ثبّت دكان على جوال الكاشير أو تابلت المطبخ من المتصفح مباشرة.',
  },
  {
    icon: Store,
    title: 'متعدد الفروع',
    body: 'أدر فروعك وطاولاتك ومنتجاتك من حساب واحد، مع تقارير موحّدة.',
  },
];

const PLAN_ITEMS = [
  'قائمة QR غير محدودة',
  'شاشة مطبخ (KDS)',
  'نقطة بيع (POS)',
  'لوحة تحكم كاملة',
  'طلبات غير محدودة',
  'دعم عبر تيليجرام',
  'بدون عمولة على الطلبات',
];

const FAQ = [
  {
    q: 'هل أحتاج بطاقة ائتمان للتجربة؟',
    a: 'لا. نفتح لك الحساب ونجهّزه معك، والتجربة 14 يومًا كاملة بلا بطاقة. تدفع فقط إذا قررت الاستمرار.',
  },
  {
    q: 'هل تاخذون عمولة على الطلبات؟',
    a: 'لا. الاشتراك الشهري ثابت، وكل مبلغ الطلب يصل لك.',
  },
  {
    q: 'وش الأجهزة المطلوبة؟',
    a: 'جوال للعميل، وتابلت أو جوال للكاشير والمطبخ. تشتغل من المتصفح، وتقدر تثبّتها كتطبيق.',
  },
  {
    q: 'كيف يكون الدعم؟',
    a: 'عبر تيليجرام خلال ساعات العمل. نساعدك في الإعداد وأي استفسار تشغيلي.',
  },
];

export default function LandingPage() {
  const platformJsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${getSiteUrl()}#org`,
        name: 'دكان',
        url: getSiteUrl(),
        logo: `${getSiteUrl()}/og-image.png`,
        areaServed: 'BH',
      },
      {
        '@type': 'SoftwareApplication',
        name: 'دكان — إدارة المطاعم والمقاهي',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        url: getSiteUrl(),
        inLanguage: 'ar',
        description:
          'منصة إدارة مطاعم ومقاهي مع قائمة QR للطاولات، طلبات لحظية، شاشة مطبخ ونقطة بيع — في البحرين والخليج.',
        offers: {
          '@type': 'Offer',
          price: '7.000',
          priceCurrency: 'BHD',
          description: 'اشتراك شهري بعد تجربة 14 يومًا',
        },
      },
    ],
  };

  return (
    <div className="storefront min-h-dvh bg-[var(--color-bg)]">
      {/* The root layout already renders the skip link («تخطي إلى المحتوى» → #main-content).
          A second one here was a duplicate tab stop and a duplicate axe target. */}

      <header className="sticky top-0 z-[var(--z-sticky)] h-[72px] border-b border-[var(--color-border)] bg-[var(--color-bg)]/95 backdrop-blur">
        <div className="mx-auto flex h-full max-w-[1120px] items-center justify-between px-4">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-[var(--radius-md)]"
            aria-label="دكان — الرئيسية"
          >
            <DokanMark className="h-8 w-8" />
            <span className="text-h3 font-bold">دكان</span>
          </Link>
          <nav aria-label="روابط الترويسة" className="flex items-center gap-1">
            <Link href="/login" className="btn btn-ghost">
              دخول
            </Link>
            <a
              href={SIGNUP_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary"
            >
              اطلب تجربتك
            </a>
          </nav>
        </div>
      </header>

      <main id="main">
        <section className="mx-auto grid max-w-[1120px] items-center gap-12 px-4 py-16 md:py-24 lg:grid-cols-[1.15fr_0.85fr]">
          <div>
            <h1 className="max-w-[18ch] text-display font-bold leading-[1.25] text-[var(--color-text)] [text-wrap:balance]">
              من التسجيل إلى أول طلب في أقل من 7 دقائق
            </h1>
            <p className="mt-5 max-w-[34em] text-body text-[var(--color-text-secondary)]">
              دكان منصة إدارة مطاعم ومقاهي: قائمة QR لكل طاولة، طلبات تصل لحظيًا، شاشة مطبخ
              ونقطة بيع — بالعربية وRTL بالكامل.
            </p>
            <div className="mt-8 flex flex-col items-start gap-3 sm:flex-row sm:items-center">
              <a
                href={SIGNUP_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary btn-lg w-full sm:w-auto"
              >
                <MessageCircle className="h-5 w-5" aria-hidden="true" />
                ابدأ تجربة 14 يومًا مجانًا
              </a>
              <Link
                href={DEMO_MENU}
                className="inline-flex min-h-11 items-center gap-1.5 text-small font-semibold text-[var(--color-accent)] underline-offset-4 hover:underline"
              >
                شاهد قائمة حقيقية
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <p className="mt-4">
              <Link
                href="/register"
                className="inline-flex min-h-11 items-center text-small text-[var(--color-text-secondary)] underline-offset-4 hover:text-[var(--color-accent)] hover:underline"
              >
                أنشئ حسابك بنفسك
              </Link>
            </p>
          </div>

          <figure className="mx-auto w-full max-w-[260px]">
            <div className="overflow-hidden rounded-[2.25rem] border-[6px] border-[var(--color-text)] bg-[var(--color-surface)]">
              <picture>
                <source
                  type="image/avif"
                  srcSet="/demo/menu-480.avif 480w, /demo/menu-720.avif 720w"
                  sizes="260px"
                />
                <source
                  type="image/webp"
                  srcSet="/demo/menu-480.webp 480w, /demo/menu-720.webp 720w"
                  sizes="260px"
                />
                <img
                  src="/demo/menu-480.webp"
                  alt="قائمة متجر يعمل الآن على دكان"
                  width={390}
                  height={844}
                  fetchPriority="low"
                  decoding="async"
                  className="h-[440px] w-full object-cover object-top"
                />
              </picture>
            </div>
            <figcaption className="mt-4 text-center text-small text-[var(--color-text-secondary)]">
              قائمة متجر يعمل الآن على دكان
            </figcaption>
          </figure>
        </section>

        <section className="border-y border-[var(--color-border)] bg-[var(--color-surface)]">
          <div className="mx-auto max-w-[1120px] px-4 py-16 md:py-24">
            <h2 className="text-h2 font-bold">ثلاث خطوات، وبس</h2>
            <ol className="mt-10 grid gap-10 md:grid-cols-3">
              {STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--color-border-strong)] text-small font-bold">
                    <Num>{index + 1}</Num>
                  </span>
                  <div>
                    <h3 className="text-h3 font-semibold">{step.title}</h3>
                    <p className="mt-1.5 text-small text-[var(--color-text-secondary)]">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-[1120px] px-4 py-16 md:py-24">
          <h2 className="text-h2 font-bold">كل ما تحتاجه لتشغيل الطلبات</h2>
          <ul className="mt-10 divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <li key={feature.title} className="grid gap-3 py-8 md:grid-cols-[240px_1fr] md:gap-10">
                  <div className="flex items-center gap-3">
                    <Icon className="h-5 w-5 shrink-0 text-[var(--color-text)]" aria-hidden="true" />
                    <h3 className="text-h3 font-semibold">{feature.title}</h3>
                  </div>
                  <p className="max-w-[48ch] text-body text-[var(--color-text-secondary)]">
                    {feature.body}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>

        <section id="pricing" className="border-y border-[var(--color-border)] bg-[var(--color-surface)]">
          <div className="mx-auto max-w-[1120px] px-4 py-16 md:py-24">
            <div className="grid gap-10 lg:grid-cols-2 lg:gap-16">
              <div>
                <h2 className="text-h2 font-bold">باقة واحدة</h2>
                <p className="mt-3 max-w-[34em] text-body text-[var(--color-text-secondary)]">
                  لا رسوم خفية ولا عقود. جرّب 14 يومًا كاملة، وادفع لما تكون جاهز.
                </p>
                <ul className="mt-8 grid gap-3 sm:grid-cols-2">
                  {PLAN_ITEMS.map((item) => (
                    <li key={item} className="flex items-start gap-2 text-small">
                      <Check
                        className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-success)]"
                        aria-hidden="true"
                      />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-[var(--radius-xl)] border border-[var(--color-border-strong)] bg-[var(--color-bg)] p-8">
                <p className="text-small font-semibold text-[var(--color-text-secondary)]">
                  اشتراك شهري
                </p>
                <p className="mt-2 flex items-baseline gap-2">
                  <span className="text-display font-bold leading-none">
                    <Num>7</Num>
                  </span>
                  <span className="text-body font-semibold text-[var(--color-text-secondary)]">
                    د.ب / شهريًا
                  </span>
                </p>
                <p className="mt-2 text-small text-[var(--color-text-secondary)]">
                  بعد 14 يوم تجربة مجانية كاملة
                </p>
                <a
                  href={SIGNUP_WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary btn-lg mt-7 w-full"
                >
                  <MessageCircle className="h-5 w-5" aria-hidden="true" />
                  ابدأ تجربتك المجانية
                </a>
                <p className="mt-3 text-caption text-[var(--color-text-secondary)]">
                  نفتح لك الحساب ونجهّزه معك، بلا بطاقة ائتمان.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-[1120px] px-4 py-16 md:py-24">
          <h2 className="text-h2 font-bold">أسئلة شائعة</h2>
          <div className="mt-6 divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
            {FAQ.map((item) => (
              <details key={item.q} className="group">
                {/* The row is the target: py-5 on <details> put the 44px floor on the
                    block, not on the clickable <summary> (27px → a thumb miss on a phone). */}
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-3 text-body font-semibold">
                  {item.q}
                  <span
                    aria-hidden="true"
                    className="text-[var(--color-text-secondary)] transition-transform group-open:rotate-45"
                  >
                    +
                  </span>
                </summary>
                <p className="mt-3 max-w-[60ch] text-small text-[var(--color-text-secondary)]">
                  {item.a}
                </p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--color-border)]">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-4 px-4 py-10 text-small text-[var(--color-text-secondary)] sm:flex-row sm:items-center sm:justify-between">
          <p>© {COPYRIGHT_YEAR} دكان — منصة إدارة المطاعم والمقاهي</p>
          <nav aria-label="روابط التذييل" className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Link
              href="/terms"
              prefetch={false}
              className="inline-flex min-h-11 items-center hover:text-[var(--color-accent)]"
            >
              الشروط
            </Link>
            <Link
              href="/privacy"
              prefetch={false}
              className="inline-flex min-h-11 items-center hover:text-[var(--color-accent)]"
            >
              الخصوصية
            </Link>
            <a
              href={SUPPORT_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center hover:text-[var(--color-accent)]"
            >
              واتساب
            </a>
            <a
              href="tel:+97336897959"
              dir="ltr"
              className="inline-flex min-h-11 items-center tabular-nums"
            >
              +973 3689 7959
            </a>
          </nav>
        </div>
      </footer>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(platformJsonLd) }}
      />
    </div>
  );
}
