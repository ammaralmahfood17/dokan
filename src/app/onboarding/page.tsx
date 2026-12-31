'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { generateSlug } from '@/lib/utils';
import { getSiteHost } from '@/lib/site-url';
import { CURRENCIES, DEFAULT_PRIMARY_COLOR } from '@/lib/types';
import { MENU_TEMPLATES, MENU_TEMPLATE_IDS, type MenuTemplateId } from '@/lib/menu-templates';
import { Button } from '@/components/ui/button';
import { StorePreviewHeader } from '@/components/onboarding/store-preview-header';
import { resolveLegibleFill } from '@/lib/contrast';
import { createClient } from '@/lib/supabase/client';
import { Store, Globe, Palette, Check } from 'lucide-react';
import { Stepper } from '@/components/ui/stepper';

/** D2: 8 merchant brand presets — neutral default + a spread; free hex stays. */
const BRAND_PRESETS = [
  '#B4234A', '#4F46E5', '#0F766E', '#B45309', '#C2362B', '#334155', '#7C3AED', '#047857',
];

type Step = 1 | 2 | 3;

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>(1);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [currency, setCurrency] = useState('BHD');
  const [primaryColor, setPrimaryColor] = useState(DEFAULT_PRIMARY_COLOR);
  // Optional starter menu. 'list' = no template, keep the store empty.
  const [template, setTemplate] = useState<MenuTemplateId | ''>('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);

  const autoSlug = useMemo(() => generateSlug(name), [name]);
  // The 48px preview bar below paints the same tenant fill; resolve it once per render.
  const previewBrand = resolveLegibleFill(primaryColor);

  const effectiveSlug = slugTouched ? slug : autoSlug;

  // Redirect if already has project or not logged in
  // Prefill name from full_name in signup metadata
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.replace('/login?next=/onboarding');
        return;
      }

      const metaFullName = (user.user_metadata?.full_name as string) || '';
      const emailLocal = user.email ? user.email.split('@')[0] : '';
      setName((currentName) => currentName || metaFullName || emailLocal || 'متجري');

      const { data: membership, error: membershipErr } = await supabase
        .from('staff_members')
        .select('id')
        .eq('user_id', user.id)
        .limit(1)
        .maybeSingle();

      if (!cancelled) {
        if (membershipErr) {
          // A transient read must not read as «لا يوجد متجر» — that would show the
          // create form to a merchant who already owns one (duplicate-store risk).
          setError('ما قدرنا نتأكد من حسابك — أعد تحميل الصفحة.');
          setChecking(false);
        } else if (membership) {
          router.replace('/dashboard');
        } else {
          setChecking(false);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [router]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch('/api/onboarding/project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          slug: effectiveSlug.trim(),
          currency,
          primaryColor,
          template: template || undefined,
        }),
      });
      const data = (await res.json()) as { error?: string; redirect?: string };

      if (!res.ok) {
        if (res.status === 409 && data.redirect) {
          router.push(data.redirect);
          return;
        }
        if (res.status === 409 && data.error?.includes('مستخدم')) {
          const newSlug = `${effectiveSlug}-${Math.random().toString(36).slice(2, 6)}`;
          setSlug(newSlug);
          setSlugTouched(true);
          setError('اخترنا لك معرّف ثاني — جرّب مرة ثانية.');
          setLoading(false);
          return;
        }
        setError(data.error || 'فشل إنشاء المتجر');
        setLoading(false);
        return;
      }

      router.push('/dashboard');
      router.refresh();
    } catch {
      setError('تعذّر الاتصال بالخادم');
      setLoading(false);
    }
  }

  if (checking) {
    return (
      <main className="flex min-h-dvh items-center justify-center px-4 text-sm text-[var(--color-text-secondary)]">
        <h1 className="sr-only">تهيئة المتجر</h1>
        <p role="status">جاري التحميل…</p>
      </main>
    );
  }

  return (
    <main className="storefront flex min-h-dvh items-center justify-center bg-[var(--color-bg)] px-4 py-10">
      <div className="w-full max-w-md">
        {/* Progress indicator */}
        <Stepper step={step} total={3} className="mb-6" />

        {error && (
          <div className="mb-4 rounded-[var(--radius-md)] border border-[var(--color-danger)]/20 bg-[var(--color-danger-tint)] px-3 py-2 text-xs text-[var(--color-danger)]">
            {error}
          </div>
        )}

        <form onSubmit={onSubmit}>
          {/* Step 1: Store Name + Slug */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-primary-tint)] text-[var(--color-primary)]"
                >
                  <Store className="h-5 w-5" />
                </div>
                <div>
                  <h1 className="text-xl font-bold">اسم المتجر</h1>
                  <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                    اختر اسماً لمتجرك — سيظهر للعملاء في القائمة.
                  </p>
                </div>
              </div>
              <div className="field">
                <label className="label" htmlFor="name">اسم المتجر</label>
                <input
                  id="name"
                  className="input"
                  required
                  minLength={2}
                  maxLength={80}
                  placeholder="مثال: مقهى النخلة"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="card card-body bg-[var(--color-bg)]">
                <p className="text-xs text-[var(--color-text-muted)]">معاينة الرابط:</p>
                <p className="mt-1 text-sm font-bold" dir="ltr">
                  {getSiteHost()}/menu/{effectiveSlug || '…'}/table-1
                </p>
              </div>

              {/* Live store preview */}
              {name.trim().length >= 2 && (
                <div className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border)] transition-colors">
                  <StorePreviewHeader name={name} color={primaryColor} />
                  <div className="flex gap-1 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2">
                    <span className="rounded-full bg-[var(--color-primary-tint)] px-3 py-1 text-caption font-bold text-[var(--color-primary)]">الكل</span>
                    <span className="rounded-full border border-[var(--color-border)] px-3 py-1 text-caption font-bold text-[var(--color-text-secondary)]">مشروبات</span>
                    <span className="rounded-full border border-[var(--color-border)] px-3 py-1 text-caption font-bold text-[var(--color-text-secondary)]">طعام</span>
                  </div>
                  <div className="space-y-2 bg-[var(--color-surface)] p-3">
                    <div className="flex items-center gap-2">
                      <div className="h-10 w-10 rounded-[var(--radius-sm)] bg-[var(--color-bg)]" />
                      <div className="min-w-0 flex-1">
                        <div className="h-3 w-24 rounded bg-[var(--color-bg)]" />
                        <div className="mt-1 h-2 w-32 rounded bg-[var(--color-bg)]" />
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="h-10 w-10 rounded-[var(--radius-sm)] bg-[var(--color-bg)]" />
                      <div className="min-w-0 flex-1">
                        <div className="h-3 w-20 rounded bg-[var(--color-bg)]" />
                        <div className="mt-1 h-2 w-28 rounded bg-[var(--color-bg)]" />
                      </div>
                    </div>
                  </div>
                  <div className="border-t border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-2 text-center text-caption font-semibold" style={{ color: primaryColor }}>
                    معاينة حية — القائمة العامة
                  </div>
                </div>
              )}
              <Button
                type="button"
                block
                disabled={name.trim().length < 2}
                onClick={() => setStep(2)}
              >
                التالي
              </Button>
            </div>
          )}

          {/* Step 2: Slug + Currency */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-primary-tint)] text-[var(--color-primary)]">
                  <Globe className="h-5 w-5" />
                </div>
                <div>
                  <h1 className="text-xl font-bold">الرابط والعملة</h1>
                  <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                    عدّل معرّف المتجر واختر عملتك.
                  </p>
                </div>
              </div>
              <div className="field">
                <label className="label" htmlFor="slug-step2">معرّف الرابط (slug)</label>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[var(--color-text-muted)] shrink-0">/menu/</span>
                  <input
                    id="slug-step2"
                    className="input"
                    required
                    dir="ltr"
                    maxLength={60}
                    value={effectiveSlug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                    }}
                  />
                </div>
                <p className="hint">
                  سيظهر في الرابط: /{effectiveSlug || '…'}/menu/table-1
                </p>
                {autoSlug && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {[autoSlug, autoSlug.slice(0, 12).replace(/-+$/, ''), autoSlug.slice(0, 8).replace(/-+$/, '')]
                      .filter((v, i, arr) => v && arr.indexOf(v) === i)
                      .slice(0, 3)
                      .map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => { setSlug(s); setSlugTouched(true); }}
                          className="min-h-12 rounded-full border border-[var(--color-border-strong)] px-3 text-caption font-semibold text-[var(--color-text-secondary)] hover:border-[var(--color-ink)] hover:text-[var(--color-text)]"
                          dir="ltr"
                        >
                          {s}
                        </button>
                      ))}
                  </div>
                )}
              </div>
              <div className="field">
                <label htmlFor="currency-step2" className="label">العملة</label>
                <select
                  id="currency-step2"
                  className="select"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c.value} value={c.value}>{c.label}</option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="brand-color" className="label">اللون الأساسي</label>
                <div className="flex items-center gap-3">
                  <input
                    id="brand-color"
                    type="color"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="h-12 w-12 cursor-pointer rounded border border-[var(--color-border)]"
                  />
                  <input
                    id="brand-color-hex"
                    aria-label="رمز اللون (HEX)"
                    className="input flex-1"
                    dir="ltr"
                    value={primaryColor}
                    maxLength={7}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    pattern="^#[0-9A-Fa-f]{6}$"
                  />
                </div>
                <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="ألوان جاهزة">
                  {BRAND_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setPrimaryColor(c)}
                      aria-pressed={primaryColor.toLowerCase() === c.toLowerCase()}
                      aria-label={`اللون ${c}`}
                      className={`h-12 w-12 rounded-full border-2 transition-transform ${
                        primaryColor.toLowerCase() === c.toLowerCase()
                          ? 'border-[var(--color-ink)]'
                          : 'border-transparent'
                      }`}
                      style={{ background: c }}
                    />
                  ))}
                </div>
                <div
                  className="mt-3 h-12 rounded-[var(--radius-md)] flex items-center justify-center text-sm font-bold transition-colors"
                  style={{ background: previewBrand.fill, color: previewBrand.ink }}
                >
                  معاينة: رأس القائمة
                </div>
                <p className="hint">اختر لوناً يظهر في رأس القائمة للعملاء</p>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" onClick={() => setStep(1)}>
                  السابق
                </Button>
                <Button
                  type="button"
                  block
                  disabled={!effectiveSlug.trim()}
                  onClick={() => setStep(3)}
                >
                  التالي
                </Button>
              </div>
            </div>
          )}

          {/* Step 3: Summary + Confirm */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-primary-tint)] text-[var(--color-primary)]">
                  <Palette className="h-5 w-5" />
                </div>
                <div>
                  <h1 className="text-xl font-bold">تأكيد المتجر</h1>
                  <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                    راجع بيانات متجرك قبل الإنشاء.
                  </p>
                </div>
              </div>
              <div className="card card-body space-y-2">
                <div className="flex justify-between">
                  <span className="text-xs text-[var(--color-text-muted)]">الاسم</span>
                  <span className="text-sm font-bold">{name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-xs text-[var(--color-text-muted)]">الرابط</span>
                  <span className="text-sm font-bold" dir="ltr">{effectiveSlug}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-xs text-[var(--color-text-muted)]">العملة</span>
                  <span className="text-sm font-bold">
                    {CURRENCIES.find((c) => c.value === currency)?.label || currency}
                  </span>
                </div>
              </div>
              <div className="field">
                <span className="label">ابدأ بقائمة جاهزة (اختياري)</span>
                <p className="hint mb-2">
                  نضيف تصنيفات وأصنافاً بأسعار تقدر تعدّلها أو تحذفها — يأخذ منك ثانية واحدة بدل
                  كتابة كل صنف.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {MENU_TEMPLATE_IDS.map((id) => {
                    const t = MENU_TEMPLATES[id];
                    const active = template === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setTemplate(active ? '' : id)}
                        aria-pressed={active}
                        className={`min-h-[64px] rounded-[var(--radius-md)] border px-3 py-2 text-start transition-colors ${
                          active
                            ? 'border-[var(--color-primary)] bg-[var(--color-primary-tint)]'
                            : 'border-[var(--color-border)] bg-[var(--color-surface)]'
                        }`}
                      >
                        <span className="block text-sm font-bold">{t.label}</span>
                        <span className="mt-0.5 block text-caption text-[var(--color-text-secondary)]">
                          {t.hint}
                        </span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setTemplate('')}
                    aria-pressed={template === ''}
                    className={`min-h-[64px] rounded-[var(--radius-md)] border px-3 py-2 text-start transition-colors ${
                      template === ''
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary-tint)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface)]'
                    }`}
                  >
                    <span className="block text-sm font-bold">بدون قائمة</span>
                    <span className="mt-0.5 block text-caption text-[var(--color-text-secondary)]">
                      أدخل أصنافك بنفسك
                    </span>
                  </button>
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" onClick={() => setStep(2)}>
                  السابق
                </Button>
                <Button
                  type="submit"
                  block
                  disabled={loading}
                >
                  {loading ? 'جاري الإنشاء…' : 'أنشئ متجرك الآن'}
                </Button>
              </div>
            </div>
          )}
        </form>
      </div>
    </main>
  );
}
