import Link from 'next/link';
import {
  MessageCircle,
  ArrowLeft,
  Check,
  Plus,
} from 'lucide-react';
import {
  SUPPORT_PHONE_DISPLAY,
  SUPPORT_PHONE_TEL,
  SUPPORT_WHATSAPP_URL,
  SIGNUP_WHATSAPP_URL,
} from '@/lib/support';
import { PLAN_PRICE_BHD } from '@/lib/plan';
import { ORDER_STATUS_TONE } from '@/lib/status-tone';
import { serializeJsonLd } from '@/lib/jsonld';
import { getSiteUrl } from '@/lib/site-url';
import { Num, Money } from '@/components/ui/money';
import { Badge } from '@/components/ui/badge';
import { DokanMark } from '@/components/brand/dokan-mark';
import { DEMO_PROJECT_SLUG, DEMO_TABLE_SLUG, DEMO_TABLE_TOKEN } from '@/lib/demo';

/** One public, ORDERABLE demo: the table token turns browse into a real order. */
const DEMO_MENU = `/${DEMO_PROJECT_SLUG}/menu/${DEMO_TABLE_SLUG}#k=${DEMO_TABLE_TOKEN}`;

/** Landing page: prerendered (force-static) and CDN-served, with the static CSP for this path.
 *  It has no data reads — the per-request render existed only for the nonce (F-7) and became the
 *  largest remaining CPU consumer after the menu was cached again (36 invocations / ~3.6 s CPU in
 *  a 30-minute window, ~100 ms each). src/lib/csp.ts gives exactly `/` the static policy. */
export const dynamic = 'force-static';

const COPYRIGHT_YEAR = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  timeZone: 'Asia/Bahrain',
}).format(new Date());

const STEPS = [
  { title: 'راسلنا', body: 'نفتح لك الحساب ونرفع قائمتك معك في نفس اليوم.' },
  { title: 'أضف منتجاتك', body: 'الأصناف والأسعار والصور، أو ابدأ بمنتجات جاهزة.' },
  { title: 'استقبل الطلبات', body: 'اطبع QR للطاولات، وتابع الطلبات لحظيًا.' },
];

const FEATURES = [
  {
    title: 'QR للطاولات',
    body: 'كل طاولة لها رمز ورابط خاص. العميل يمسح ويطلب خلال ثوانٍ، بلا تطبيق.',
  },
  {
    title: 'طلبات لحظية وشاشة مطبخ',
    body: 'الطلب يظهر في المطبخ فور وصوله، مع تنبيه صوتي وحالة واضحة لكل تذكرة.',
  },
  {
    title: 'تطبيق قابل للتثبيت',
    body: 'ثبّت دكان على جوال الكاشير أو تابلت المطبخ من المتصفح مباشرة.',
  },
  {
    title: 'مخزون ومكوّنات',
    body: 'كل صنف يخصم مكوّناته تلقائيًا، وتعرف شنو خلص قبل لا يخلص.',
  },
];

const PLAN_ITEMS = [
  'قائمة QR غير محدودة',
  'شاشة مطبخ (KDS)',
  'نقطة بيع (POS)',
  'لوحة تحكم كاملة',
  'طلبات غير محدودة',
  'دعم عبر واتساب',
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
    a: 'عبر واتساب خلال ساعات العمل. نساعدك في الإعداد وأي استفسار تشغيلي.',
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
          price: PLAN_PRICE_BHD.toFixed(3),
          priceCurrency: 'BHD',
          description: 'اشتراك شهري بعد تجربة 14 يومًا',
        },
      },
    ],
  };

  return (
    <div className="storefront min-h-dvh bg-[var(--color-bg)]">
      <header className="sticky top-0 z-[var(--z-sticky)] h-[72px] border-b border-[var(--color-border)] bg-[var(--color-bg)]/95 backdrop-blur">
        <div className="mx-auto flex h-full max-w-[1120px] items-center justify-between gap-2 px-4 sm:gap-6">
          {/* Below 380px there is no room for the mark AND the wordmark AND the two
              actions: 32 + 47 + 219 needs 322px in a 288px row at 320, and only 7px
              of slack remained at 360 (measured 2026-12-09). The function keeps its
              place, the wordmark returns as soon as it fits, and the link keeps its
              accessible name either way. p-2/-m-2 gives the mark a 48px tap target
              without moving the 32px row: under 380 this link IS icon-only. */}
          <Link
            href="/"
            className="-m-2 flex items-center gap-2.5 rounded-[var(--radius-md)] p-2"
            aria-label="دكان — الرئيسية"
          >
            <DokanMark className="h-8 w-8" />
            <span className="hidden font-display text-h3 font-bold min-[380px]:inline">دكان</span>
          </Link>
          <nav aria-label="روابط الترويسة" className="flex items-center gap-1">
            <Link href="/login" className="btn btn-ghost">
              دخول
            </Link>
            <a
              href={SIGNUP_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-ghost"
            >
              اطلب فتح متجرك
            </a>
          </nav>
        </div>
      </header>

      <main id="main">
        {/* HERO — the claim beside the product's own kitchen board */}
        <section className="mx-auto grid max-w-[1120px] items-center gap-12 px-4 py-16 md:py-20 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
          <div>
            <h1 className="max-w-[18ch] text-display font-bold leading-[1.25] text-[var(--color-text)] [text-wrap:balance]">
              من رسالة واتساب إلى أول طلب في نفس اليوم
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
                اطلب فتح متجرك
              </a>
              <Link
                href={DEMO_MENU}
                className="inline-flex min-h-12 items-center gap-1.5 text-small font-semibold text-[var(--color-accent)] underline-offset-4 hover:underline"
              >
                شاهد قائمة حقيقية
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <dl className="mt-10 flex flex-wrap gap-x-10 gap-y-4">
              <div>
                <dt className="text-caption text-[var(--color-text-muted)]">التجربة</dt>
                <dd className="mt-0.5 text-h3 font-bold">
                  <Num>14</Num> يومًا
                </dd>
              </div>
              <div>
                <dt className="text-caption text-[var(--color-text-muted)]">الاشتراك</dt>
                <dd className="mt-0.5 text-h3 font-bold">
                  <Money amount={PLAN_PRICE_BHD} /> شهريًا
                </dd>
              </div>
              <div>
                <dt className="text-caption text-[var(--color-text-muted)]">العمولة</dt>
                <dd className="mt-0.5 text-h3 font-bold">صفر</dd>
              </div>
            </dl>
          </div>

          {/* The kitchen board is the product: real tickets, real statuses, in the app's own colours. */}
          <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface-sunken)] p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-small font-semibold">
                المطبخ — فرع السيف
                {/* A sample board showing live-looking numbers must say it is a sample
                    (critique 2027-01-02, F22). */}
                <Badge tone="neutral">مثال</Badge>
              </p>
              <p className="flex items-center gap-1.5 text-caption text-[var(--color-success)]">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--color-success)]" />
                متصل
              </p>
            </div>
            <div className="grid gap-3">
              {[
                {
                  no: 1043,
                  tone: ORDER_STATUS_TONE.pending,
                  label: 'قيد الانتظار',
                  table: 4,
                  total: '2.500',
                  items: ['شاي كرك ×2', 'خبز بيض ×1'],
                },
                {
                  no: 1042,
                  tone: ORDER_STATUS_TONE.preparing,
                  label: 'قيد التحضير',
                  table: 7,
                  total: '1.800',
                  items: ['عصير برتقال ×2', 'كروسان ×1'],
                },
                {
                  no: 1041,
                  tone: ORDER_STATUS_TONE.ready,
                  label: 'جاهز',
                  table: 12,
                  total: '3.200',
                  items: ['شاي أحمر ×1', 'كيك تمر ×2'],
                },
              ].map((ticket) => (
                <article
                  key={ticket.no}
                  className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-small font-semibold">
                      <Num>{'#'}{ticket.no}</Num>
                    </p>
                    <Badge tone={ticket.tone}>{ticket.label}</Badge>
                  </div>
                  <ul className="mt-3 space-y-1 text-small text-[var(--color-text-secondary)]">
                    {ticket.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                  <div className="mt-3 flex items-center justify-between border-t border-[var(--color-border)] pt-3 text-small font-semibold">
                    <span>طاولة {ticket.table}</span>
                    <span><Money amount={Number(ticket.total)} /></span>
                  </div>
                </article>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-x-7 gap-y-2 border-t border-[var(--color-border)] pt-4 text-caption text-[var(--color-text-secondary)]">
              <span>
                طلبات اليوم <b className="font-semibold text-[var(--color-text)]"><Num>38</Num></b>
              </span>
              <span>
                متوسط التحضير <b className="font-semibold text-[var(--color-text)]"><Num>6</Num> دقائق</b>
              </span>
              <span>
                المبيعات <b className="font-semibold text-[var(--color-text)]"><Money amount={412.5} /></b>
              </span>
            </div>
          </div>
        </section>

        {/* STEPS — one band, on the sunken surface */}
        <section className="border-y border-[var(--color-border)] bg-[var(--color-surface-sunken)]">
          <div className="mx-auto max-w-[1120px] px-4 py-16 md:py-20">
            <h2 className="text-h2 font-bold">ثلاث خطوات، وبس</h2>
            <ol className="mt-10 grid gap-8 md:grid-cols-3 md:gap-10">
              {STEPS.map((step, index) => (
                <li
                  key={step.title}
                  className="border-t border-[var(--color-border-strong)] pt-4"
                >
                  <span className="block text-caption font-semibold text-[var(--color-text-muted)]">
                    <Num>{String(index + 1).padStart(2, '0')}</Num>
                  </span>
                  <h3 className="mt-2 text-h3 font-semibold">{step.title}</h3>
                  <p className="mt-1.5 text-small text-[var(--color-text-secondary)]">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* PRODUCT — the guest side, with the real menu on a phone */}
        <section className="mx-auto grid max-w-[1120px] items-center gap-12 px-4 py-16 md:py-20 lg:grid-cols-[1fr_380px] lg:gap-16">
          <div>
            <h2 className="text-h2 font-bold">العميل يمسح الرمز ويطلب، بلا تطبيق</h2>
            <p className="mt-3 max-w-[34em] text-body text-[var(--color-text-secondary)]">
              قائمة المتجر تفتح على جوال العميل بلغة المطعم وصوره وأسعاره. يختار، يرسل، والطلب
              يوصل للمطبخ في نفس اللحظة.
            </p>
            <ul className="mt-8 grid gap-3">
              {[
                'السعر يُحسب في السيرفر، لا في المتصفح',
                'لكل طاولة رابطها، فما يختلط طلب بطاولة',
                'طلب الموظف والفاتورة من نفس القائمة',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2 text-small">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-success)]" aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <figure className="mx-auto w-full max-w-[300px]">
            <div className="overflow-hidden rounded-[2rem] border-[6px] border-[var(--color-text)] bg-[var(--color-surface)]">
              <picture>
                <source
                  type="image/avif"
                  srcSet="/demo/menu-480.avif 480w, /demo/menu-720.avif 720w"
                  sizes="300px"
                />
                <source
                  type="image/webp"
                  srcSet="/demo/menu-480.webp 480w, /demo/menu-720.webp 720w"
                  sizes="300px"
                />
                <img
                  src="/demo/menu-480.webp"
                  alt="قائمة متجر يعمل الآن على دكان، مفتوحة على جوال العميل"
                  width={390}
                  height={844}
                  loading="lazy"
                  decoding="async"
                  className="h-[520px] w-full object-cover object-top"
                />
              </picture>
            </div>
          </figure>
        </section>

        {/* TICKET RAIL — the product's own material (a docket, an order number, a status
            that moves) instead of a generic four-tile feature grid (critique 2027-01-02, F23). */}
        <section className="border-t border-[var(--color-border)] bg-[var(--color-surface)]">
          <div className="mx-auto max-w-[1120px] px-4 py-16 md:py-20">
            <h2 className="text-h2 font-bold">ورقة واحدة تلفّ كل شي</h2>
            <p className="mt-3 max-w-[36em] text-body text-[var(--color-text-secondary)]">
              نفس التذكرة تطلع على طاولة 7، وتقرأها المطبخ، وتروح للكاشير — برقم واحد وحالة
              واحدة ما تتبدّل بين شاشة وشاشة.
            </p>

            <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] lg:gap-12">
              <article
                aria-label="مثال تذكرة طلب"
                className="h-fit rounded-[var(--radius-lg)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-5"
              >
                <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-dashed border-[var(--color-border)] pb-3">
                  <span className="font-[family-name:var(--font-display)] text-h2 font-bold tabular-nums">
                    <Num>{'#'}1043</Num>
                  </span>
                  <span className="text-caption font-semibold text-[var(--color-text-secondary)]">
                    طاولة <Num>7</Num> · أبو علي
                  </span>
                </header>
                <ul className="mt-3 space-y-2 text-small">
                  <li className="flex items-baseline justify-between gap-3">
                    <span>
                      <Num>2</Num>× شاي كرك
                    </span>
                    <Money amount={3} className="font-semibold" />
                  </li>
                  <li className="flex items-baseline justify-between gap-3">
                    <span>
                      <Num>1</Num>× كيك شوكولاتة
                    </span>
                    <Money amount={1.5} className="font-semibold" />
                  </li>
                </ul>
                <footer className="mt-3 flex items-baseline justify-between gap-3 border-t border-dashed border-[var(--color-border)] pt-3 text-body font-bold">
                  <span>الإجمالي</span>
                  <Money amount={4.5} />
                </footer>
              </article>

              <ol className="grid content-center gap-3">
                <li className="flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] p-4">
                  <span
                    aria-hidden="true"
                    className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--color-warn)]"
                  />
                  <div>
                    <h3 className="text-h3 font-semibold">قيد الانتظار</h3>
                    <p className="mt-0.5 text-small text-[var(--color-text-secondary)]">
                      وصلت من الجوال. المطبخ يشوفها قبل ما يقفل الزبون الشاشة.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] p-4">
                  <span
                    aria-hidden="true"
                    className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--color-primary)]"
                  />
                  <div>
                    <h3 className="text-h3 font-semibold">قيد التحضير</h3>
                    <p className="mt-0.5 text-small text-[var(--color-text-secondary)]">
                      صارت مع الشيف. كل طبق عليه صح لما يخلص، والتذكرة تعرف وين وصلت.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] p-4">
                  <span
                    aria-hidden="true"
                    className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--color-success)]"
                  />
                  <div>
                    <h3 className="text-h3 font-semibold">جاهز</h3>
                    <p className="mt-0.5 text-small text-[var(--color-text-secondary)]">
                      ناديناه بالاسم. الزبون يشوف رقمه على شاشته بلا ما يسأل أحد.
                    </p>
                  </div>
                </li>
              </ol>
            </div>

            <ul className="mt-12 grid gap-x-10 gap-y-4 border-t border-[var(--color-border)] pt-8 md:grid-cols-2">
              {FEATURES.map((feature) => (
                <li key={feature.title} className="flex items-start gap-2.5">
                  <Check
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-success)]"
                    aria-hidden="true"
                  />
                  <div>
                    <h3 className="text-h3 font-semibold">{feature.title}</h3>
                    <p className="mt-1 text-small text-[var(--color-text-secondary)]">
                      {feature.body}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* PRICE + FAQ — one plan beside the questions */}
        <section id="pricing" className="border-t border-[var(--color-border)]">
          <div className="mx-auto max-w-[1120px] px-4 py-16 md:py-20">
            <h2 className="text-h2 font-bold">باقة واحدة، بلا رسوم خفية</h2>
            <p className="mt-3 max-w-[34em] text-body text-[var(--color-text-secondary)]">
              جرّب 14 يومًا كاملة، وادفع لما تكون جاهز.
            </p>
            <div className="mt-10 grid gap-10 lg:grid-cols-[380px_1fr] lg:gap-16">
              <div className="rounded-[var(--radius-xl)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-8">
                <p className="text-small font-semibold text-[var(--color-text-secondary)]">اشتراك شهري</p>
                <p className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  {/* text-display here is 40px before any breakpoint: «11.000 BHD» in it is
                      wider than the 320px card's inner box and scrolled the whole landing
                      sideways (quality watch, 2027-01-02). h1 on phones, display from sm. */}
                  <Money
                    amount={PLAN_PRICE_BHD}
                    className="text-h1 font-bold leading-none sm:text-display"
                  />
                  <span className="text-body font-semibold text-[var(--color-text-secondary)]">
                    شهريًا
                  </span>
                </p>
                <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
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
                <a
                  href={SIGNUP_WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary btn-lg mt-7 w-full"
                >
                  <MessageCircle className="h-5 w-5" aria-hidden="true" />
                  اطلب فتح متجرك
                </a>
                <p className="mt-3 text-caption text-[var(--color-text-secondary)]">
                  نفتح لك الحساب ونجهّزه معك، بلا بطاقة ائتمان.
                </p>
              </div>

              <div>
                <h3 className="text-h2 font-bold">أسئلة شائعة</h3>
                <div className="mt-6 divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
                  {FAQ.map((item) => (
                    <details key={item.q} className="group">
                      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-3 text-body font-semibold">
                        {item.q}
                        <Plus
                          aria-hidden="true"
                          className="h-5 w-5 shrink-0 text-[var(--color-text-secondary)] transition-transform group-open:rotate-45"
                        />
                      </summary>
                      <p className="mb-3 mt-1 max-w-[60ch] text-small text-[var(--color-text-secondary)]">
                        {item.a}
                      </p>
                    </details>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--color-border)] bg-[var(--color-surface)]">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-4 px-4 py-10 text-small text-[var(--color-text-secondary)] sm:flex-row sm:items-center sm:justify-between">
          <p>© {COPYRIGHT_YEAR} دكان — منصة إدارة المطاعم والمقاهي</p>
          <nav aria-label="روابط التذييل" className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Link
              href="/terms"
              prefetch={false}
              className="inline-flex min-h-12 min-w-11 items-center justify-center hover:text-[var(--color-accent)]"
            >
              الشروط
            </Link>
            <Link
              href="/privacy"
              prefetch={false}
              className="inline-flex min-h-12 min-w-11 items-center justify-center hover:text-[var(--color-accent)]"
            >
              الخصوصية
            </Link>
            <a
              href={SUPPORT_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 min-w-11 items-center justify-center hover:text-[var(--color-accent)]"
            >
              واتساب
            </a>
            <a
              href={SUPPORT_PHONE_TEL}
              dir="ltr"
              className="inline-flex min-h-12 items-center tabular-nums"
            >
              {SUPPORT_PHONE_DISPLAY}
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
