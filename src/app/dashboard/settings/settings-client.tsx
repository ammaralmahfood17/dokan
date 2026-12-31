'use client';

import { FormEvent, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { CURRENCIES, DEFAULT_PRIMARY_COLOR, type Project } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Toggle } from '@/components/ui/toggle';
import { PushNotificationManager } from '@/components/push-notification-manager';
import { TelegramManager } from '@/components/telegram-manager';
import { NotificationsTest } from '@/components/notifications-test';
import { NotificationPrefs } from '@/components/notification-prefs';
import { toast } from 'sonner';
import { revalidateMenuCache } from '@/lib/products-utils';
import { isValidIban, normaliseIban } from '@/lib/benefitpay';
import { parseOpeningHours, type OpeningPeriod } from '@/lib/opening-hours';

const DAY_SHORT = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
import { useRouter } from 'next/navigation';

type FieldErrors = {
  name?: string;
  color?: string;
  iban?: string;
  /** Phase 1: the fiscal identity is printed, so its shape is checked like the IBAN. */
  vatNumber?: string;
  vatRate?: string;
};

/** Option labels for «وقت انتهاء اليوم»: a 12-hour clock, because the merchant
 *  reasons in «بعد الفجر» / «بعد منتصف الليل», not in 03:00. */
function hourLabel(h: number): string {
  if (h === 0) return '12 منتصف الليل';
  if (h === 12) return '12 ظهراً';
  return h < 12 ? `${h} صباحاً` : `${h - 12} مساءً`;
}

function validateSettings(name: string, color: string): FieldErrors {
  const errors: FieldErrors = {};
  if (!name.trim()) {
    errors.name = 'اسم المتجر مطلوب';
  } else if (name.trim().length < 2) {
    errors.name = 'الاسم يجب أن يكون حرفين على الأقل';
  }
  if (!/^#[0-9A-Fa-f]{6}$/.test(color)) {
    errors.color = 'اللون غير صالح — اختر لوناً من المنتقي';
  }
  return errors;
}

const expiryFmt = new Intl.DateTimeFormat('ar', {
  numberingSystem: 'latn',
  timeZone: 'Asia/Bahrain',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

function SubscriptionCard({
  project,
  expiryDaysLeft,
}: {
  project: Project;
  expiryDaysLeft: number | null;
}) {
  const expiry = project.subscription_expires_at
    ? new Date(project.subscription_expires_at)
    : null;
  const daysLeft = expiryDaysLeft ?? Infinity;

  return (
    <div className="card card-body">
      <h2 className="mb-1 text-sm font-bold">الاشتراك</h2>
      {expiry ? (
        <p className="mb-1 text-sm text-[var(--color-text-secondary)]">
          ينتهي الاشتراك في{' '}
          <span className="font-semibold text-[var(--color-text)]">
            {expiryFmt.format(expiry)}
          </span>
          {daysLeft <= 7 && (
            <span className="mt-1 block text-xs font-medium text-[var(--color-danger)]">
              {daysLeft <= 0 ? 'الاشتراك منتهٍ' : daysLeft === 1 ? 'ينتهي غدًا' : `متبقي ${daysLeft} أيام`}
            </span>
          )}
        </p>
      ) : (
        <p className="mb-1 text-sm text-[var(--color-text-secondary)]">اشتراك دائم (بدون تاريخ انتهاء)</p>
      )}
      <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
        للتمديد والتجديد تواصل مع إدارة دكان.
      </p>
    </div>
  );
}


/**
 * Phase 0: write the project's rounding policy.
 *
 * One ACTIVE row per project (a partial unique index enforces it), so "save" is an
 * update when a policy exists and an insert otherwise, and "turn off" deactivates
 * the row rather than deleting what the merchant configured. Returns the error, if
 * any, so the caller can say which half of the form failed.
 */
async function saveRoundingPolicy(
  supabase: ReturnType<typeof createClient>,
  projectId: string,
  next: { enabled: boolean; precision: number; mode: 'half_up' | 'up'; onlyCash: boolean }
) {
  const { data: existing } = await supabase
    .from('cash_rounding_profiles')
    .select('id')
    .eq('project_id', projectId)
    .eq('is_active', true)
    .maybeSingle();

  if (!next.enabled) {
    if (!existing) return null;
    const { error } = await supabase
      .from('cash_rounding_profiles')
      .update({ is_active: false })
      .eq('id', existing.id);
    return error;
  }

  const values = {
    precision: next.precision,
    mode: next.mode,
    only_cash: next.onlyCash,
    is_active: true,
  };
  if (existing) {
    const { error } = await supabase.from('cash_rounding_profiles').update(values).eq('id', existing.id);
    return error;
  }
  const { error } = await supabase.from('cash_rounding_profiles').insert({ project_id: projectId, ...values });
  return error;
}

export function SettingsClient({
  project,
  projectId,
  expiryDaysLeft,
  rounding,
}: {
  project: Project;
  projectId: string;
  expiryDaysLeft: number | null;
  /** Phase 0: the active cash-rounding policy, or null when rounding is off. */
  rounding: { id: string; precision: number; mode: string; onlyCash: boolean } | null;
}) {
  const router = useRouter();
  const [name, setName] = useState(project.name);
  const [currency, setCurrency] = useState(project.currency);
  const [primaryColor, setPrimaryColor] = useState(
    project.primary_color || DEFAULT_PRIMARY_COLOR
  );
  const [isActive, setIsActive] = useState(project.is_active);
  // Closing the shop used to mean turning off 41 products one by one (or hiding
  // the whole store). This keeps the menu browsable and refuses only ordering.
  const [isAcceptingOrders, setIsAcceptingOrders] = useState(
    project.is_accepting_orders !== false
  );
  // ADR 0008: where a store collects BenefitPay. Empty = cash only, which is a
  // valid permanent choice — the bill screen then shows no QR at all.
  const [iban, setIban] = useState(project.iban ?? '');
  // The hour the trading day rolls over (0 = midnight). Stored per project because
  // a cart that closes at 01:30 must keep one shift in one report.
  const [dayEndHour, setDayEndHour] = useState<number>(project.day_end_hour ?? 0);
  // Phase 3 — how long a ready number stays on the pickup board (spec 85 R-4.6).
  const [readyTtl, setReadyTtl] = useState<number>(project.ready_ttl_minutes ?? 15);
  // Phase 0: cash rounding. Off by default — a store that never enables it behaves
  // exactly as before, and the POS reads this policy at settlement, not from here.
  const [roundingEnabled, setRoundingEnabled] = useState(Boolean(rounding));
  const [roundingPrecision, setRoundingPrecision] = useState<number>(rounding?.precision ?? 0.05);
  const [roundingMode, setRoundingMode] = useState<'half_up' | 'up'>(
    rounding?.mode === 'up' ? 'up' : 'half_up'
  );
  const [roundingOnlyCash, setRoundingOnlyCash] = useState<boolean>(rounding?.onlyCash ?? true);
  // PROD-02a: opening hours (Asia/Bahrain). Empty list = always open (old behaviour).
  const [openingPeriods, setOpeningPeriods] = useState<OpeningPeriod[]>(
    () => parseOpeningHours(project.opening_hours)?.periods ?? []
  );
  // Phase 1: the supplier identity every invoice prints. Empty means "not set",
  // never a guessed value — a wrong VAT number on a receipt is worse than none.
  const [legalNameAr, setLegalNameAr] = useState(project.legal_name_ar ?? '');
  const [legalNameEn, setLegalNameEn] = useState(project.legal_name_en ?? '');
  const [vatNumber, setVatNumber] = useState(project.vat_number ?? '');
  const [crNumber, setCrNumber] = useState(project.cr_number ?? '');
  const [addressAr, setAddressAr] = useState(project.address_ar ?? '');
  const [addressEn, setAddressEn] = useState(project.address_en ?? '');
  const [footerAr, setFooterAr] = useState(project.receipt_footer_ar ?? '');
  const [footerEn, setFooterEn] = useState(project.receipt_footer_en ?? '');
  const [vatRate, setVatRate] = useState(
    project.vat_rate === null || project.vat_rate === undefined ? '' : String(project.vat_rate)
  );
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  // Guards the store-disable toggle — turning the store off instantly closes
  // the customer menu (menu route filters is_active = true), so confirm first.
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const errs = validateSettings(name, primaryColor);
    const nextIban = normaliseIban(iban);
    // Shape + checksum: a single mistyped digit keeps the shape and sends the
    // merchant's money to a stranger, so the IBAN is checked here, not at the QR.
    if (nextIban && !isValidIban(nextIban)) {
      errs.iban = 'IBAN غير صحيح — 22 خانة تبدأ بـ BH، تحقق من الأرقام';
    }
    // Bahrain VAT numbers are 9 digits; a number that is not one is not printed
    // (and the invoice falls back to the non-fiscal receipt).
    const nextVat = vatNumber.replace(/\s/g, '');
    if (nextVat && !/^\d{9}$/.test(nextVat)) {
      errs.vatNumber = 'الرقم الضريبي في البحرين 9 أرقام';
    }
    const nextRate = vatRate.trim() === '' ? null : Number(vatRate);
    if (nextRate !== null && (!Number.isFinite(nextRate) || nextRate < 0 || nextRate > 100)) {
      errs.vatRate = 'النسبة بين 0 و 100';
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    // PROD-02a: a period with no days or with identical times would read as "always
    // closed" for that day — refuse it before it hits the row.
    if (openingPeriods.some((x) => x.days.length === 0 || x.open === x.close)) {
      toast.error('ساعات العمل: كل فترة تحتاج يومًا واحدًا على الأقل ووقت بداية مختلفًا عن النهاية');
      return;
    }

    setLoading(true);
    const supabase = createClient();
    try {
      const { error } = await supabase
        .from('projects')
        .update({
          name: name.trim(),
          currency,
          primary_color: primaryColor,
          is_active: isActive,
          is_accepting_orders: isAcceptingOrders,
          opening_hours: openingPeriods.length > 0 ? { periods: openingPeriods } : null,
          iban: nextIban || null,
          day_end_hour: dayEndHour,
          ready_ttl_minutes: readyTtl,
          legal_name_ar: legalNameAr.trim() || null,
          legal_name_en: legalNameEn.trim() || null,
          vat_number: nextVat || null,
          cr_number: crNumber.trim() || null,
          address_ar: addressAr.trim() || null,
          address_en: addressEn.trim() || null,
          receipt_footer_ar: footerAr.trim() || null,
          receipt_footer_en: footerEn.trim() || null,
          vat_rate: nextRate,
        })
        .eq('id', project.id);
      if (error) {
        toast.error('ما قدرت نحفظ الإعدادات — حاول مرة ثانية');
        return;
      }
      // The rounding policy lives in its own table (one active row per project), so
      // it is written after the project row: turning it OFF deactivates the row
      // instead of deleting the history of what was configured.
      const roundingErr = await saveRoundingPolicy(supabase, project.id, {
        enabled: roundingEnabled,
        precision: roundingPrecision,
        mode: roundingMode,
        onlyCash: roundingOnlyCash,
      });
      if (roundingErr) {
        toast.error('حُفظت الإعدادات، لكن سياسة التقريب لم تُحفظ — حاول مرة ثانية');
        return;
      }
      // H8 (audit 2026-11-30): the public menu is served from a tagged cache — name, currency,
      // colours and the open/closed switch all render there. Without this purge the storefront
      // could keep the OLD identity (and status) for up to 60s after the merchant saved.
      revalidateMenuCache(project.id);
      toast.success('تم الحفظ');
      router.refresh();
    } catch {
      toast.error('ما قدرت نحفظ الإعدادات — حاول مرة ثانية');
    } finally {
      setLoading(false);
    }
  }

  // Phase 3 — the board's address. The absolute URL is built from the browser at click
  // time: the server has no business guessing the host, and it keeps SSR/CSR identical.
  function copyBoardUrl() {
    const url = `${window.location.origin}/${project.slug}/board`;
    navigator.clipboard.writeText(url).then(
      () => toast.success('تم نسخ رابط شاشة الاستلام'),
      () => toast.error('ما قدرنا ننسخ — انسخه يدوياً')
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>الإعدادات</h1>
          <p>اسم المتجر، العملة، الهوية، والإشعارات</p>
        </div>
      </div>

      {/* Two columns above lg. Each card used to cap itself at max-w-lg (512px)
          inside a 1200px column, which is why the screen was one narrow ribbon
          of cards down the right edge (audit 2026-10-22). Width now comes from
          the grid cell, so a card fills its column instead of floating. */}
      <div className="grid max-w-5xl gap-4 lg:grid-cols-2 lg:items-start">
        {/* All notification setup lives in ONE card: three separate cards with three
            ink buttons competed for the eye and broke the one-primary-per-screen rule. */}
        <section
          className="card card-body lg:col-span-2"
          aria-labelledby="notifications-title"
        >
          <h2 id="notifications-title" className="text-base font-bold">
            الإشعارات
          </h2>
          <p className="mt-0.5 mb-1 text-sm text-[var(--color-text-secondary)]">
            فعّل قناة واحدة على الأقل — إشعارات المتصفح أو تيليجرام — عشان توصلك الطلبات الجديدة.
          </p>
          <div className="divide-y divide-[var(--color-border)]">
            <div className="py-4">
              <PushNotificationManager projectId={projectId} embedded />
            </div>
            <div className="py-4">
              <TelegramManager projectId={projectId} embedded />
            </div>
            <div className="py-4">
              <NotificationsTest projectId={projectId} embedded />
            </div>
            <div className="py-4">
              <NotificationPrefs projectId={projectId} embedded />
            </div>
          </div>
        </section>

        {/* Subscription — renewals/extensions are handled by the admin team only */}
        <SubscriptionCard project={project} expiryDaysLeft={expiryDaysLeft} />

        <form onSubmit={onSubmit} className="card card-body w-full">
        <div className="field">
          <label className="label" htmlFor="store-name">اسم المتجر</label>
          <input
            id="store-name"
            className={`input ${errors.name ? 'input-error' : ''}`}
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? 'store-name-error' : undefined}
            required
            maxLength={80}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
            }}
            onBlur={() => {
              const err = validateSettings(name, primaryColor);
              if (err.name) setErrors((prev) => ({ ...prev, name: err.name }));
            }}
          />
          {errors.name && <p id="store-name-error" className="error-text" role="alert">{errors.name}</p>}
        </div>

        <div className="field">
          <label className="label" htmlFor="store-slug">المعرّف (slug)</label>
          <input id="store-slug" className="input" dir="ltr" value={project.slug} disabled />
          <p className="hint">ما ينفع تغيير المعرّف بعد الإنشاء</p>
        </div>

        <div className="field">
          <label className="label" htmlFor="currency-select">العملة</label>
          <select
            id="currency-select"
            className="select"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          >
            {CURRENCIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label className="label" htmlFor="primary-color">اللون الأساسي</label>
          <div className="flex items-center gap-3">
            <input
              id="primary-color"
              type="color"
              value={primaryColor}
              onChange={(e) => {
                setPrimaryColor(e.target.value);
                if (errors.color) setErrors((prev) => ({ ...prev, color: undefined }));
              }}
              /* 44px on touch: a colour swatch is a target, and 40px failed the
                 house floor the authed matrix now enforces at 768/640. */
              className="h-12 w-12 cursor-pointer rounded border border-[var(--color-border)]"
            />
            <input
              id="store-color-hex"
              aria-label="رمز اللون (HEX)"
              className={`input flex-1 ${errors.color ? 'input-error' : ''}`}
              dir="ltr"
              aria-invalid={!!errors.color}
              aria-describedby={errors.color ? 'store-color-error' : undefined}
              value={primaryColor}
              maxLength={7}
              onChange={(e) => setPrimaryColor(e.target.value)}
              pattern="^#[0-9A-Fa-f]{6}$"
            />
          </div>
          {errors.color && <p id="store-color-error" className="error-text" role="alert">{errors.color}</p>}
        </div>

        <div className="mb-4 flex items-center justify-between gap-3 [&>div:first-child]:min-w-0">
          <label htmlFor="store-active" className="text-sm font-semibold">
            المتجر مفتوح — القائمة تظهر للزبائن
          </label>
          <Toggle
            id="store-active"
            checked={isActive}
            onChange={(v) => {
              if (!v) {
                setConfirmDeactivate(true);
              } else {
                setIsActive(true);
              }
            }}
          />
        </div>

        {/* ADR 0008: the account the table QR pays into. Optional — cash stays
            a first-class method — but without it the bill screen has no QR. */}
        <div className="field mb-4">
          <label className="label" htmlFor="store-iban">
            رقم IBAN للتحصيل (BenefitPay)
          </label>
          <input
            id="store-iban"
            className={`input ${errors.iban ? 'input-error' : ''}`}
            dir="ltr"
            autoComplete="off"
            spellCheck={false}
            maxLength={34}
            placeholder="BH00 XXXX 0000 0000 0000 00"
            aria-invalid={!!errors.iban}
            aria-describedby="store-iban-hint"
            value={iban}
            onChange={(e) => {
              setIban(e.target.value);
              if (errors.iban) setErrors((prev) => ({ ...prev, iban: undefined }));
            }}
          />
          <p id="store-iban-hint" className="hint">
            يظهر كرمز QR على شاشة الموظف عند طلب الفاتورة. اتركه فارغاً للدفع نقداً فقط.
          </p>
          {errors.iban && (
            <p className="error-text" role="alert">
              {errors.iban}
            </p>
          )}
        </div>

        {/* Phase 1: what a VAT invoice must carry. Printed only when a VAT number
            is present — an unregistered merchant keeps an ordinary receipt (spec 60
            AC 3), so leaving these blank is a valid, non-breaking state. */}
        <div className="mb-4 rounded-[var(--radius-md)] border border-[var(--color-border)] p-3">
          <h2 className="mb-1 text-sm font-bold">البيانات الضريبية</h2>
          <p className="mb-3 text-caption text-[var(--color-text-secondary)]">
            تطبع على الفاتورة. اتركها فارغة إذا لم يكن المتجر مسجلاً في ضريبة القيمة المضافة —
            حينها يطبع إيصال عادي بدون عنوان ضريبي.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="field">
              <label className="label" htmlFor="legal-name-ar">الاسم النظامي (عربي)</label>
              <input
                id="legal-name-ar"
                className="input"
                value={legalNameAr}
                onChange={(e) => setLegalNameAr(e.target.value)}
                placeholder="مؤسسة ..."
                maxLength={120}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="legal-name-en">الاسم النظامي (إنجليزي)</label>
              <input
                id="legal-name-en"
                className="input"
                dir="ltr"
                value={legalNameEn}
                onChange={(e) => setLegalNameEn(e.target.value)}
                placeholder="Company W.L.L."
                maxLength={120}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="vat-number">الرقم الضريبي (VAT)</label>
              <input
                id="vat-number"
                className="input tabular-nums"
                dir="ltr"
                inputMode="numeric"
                value={vatNumber}
                onChange={(e) => {
                  setVatNumber(e.target.value);
                  if (errors.vatNumber) setErrors((prev) => ({ ...prev, vatNumber: undefined }));
                }}
                placeholder="200012345"
                aria-invalid={!!errors.vatNumber}
              />
              {errors.vatNumber && (
                <p className="error-text" role="alert">
                  {errors.vatNumber}
                </p>
              )}
            </div>
            <div className="field">
              <label className="label" htmlFor="vat-rate">نسبة الضريبة %</label>
              <input
                id="vat-rate"
                className="input tabular-nums"
                dir="ltr"
                inputMode="decimal"
                value={vatRate}
                onChange={(e) => setVatRate(e.target.value.replace(/[^0-9.]/g, ''))}
                placeholder="10"
                aria-invalid={!!errors.vatRate}
              />
              {errors.vatRate && (
                <p className="error-text" role="alert">
                  {errors.vatRate}
                </p>
              )}
            </div>
            <div className="field">
              <label className="label" htmlFor="cr-number">السجل التجاري</label>
              <input
                id="cr-number"
                className="input tabular-nums"
                dir="ltr"
                value={crNumber}
                onChange={(e) => setCrNumber(e.target.value)}
                maxLength={40}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="address-ar">العنوان (عربي)</label>
              <input
                id="address-ar"
                className="input"
                value={addressAr}
                onChange={(e) => setAddressAr(e.target.value)}
                maxLength={200}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="address-en">العنوان (إنجليزي)</label>
              <input
                id="address-en"
                className="input"
                dir="ltr"
                value={addressEn}
                onChange={(e) => setAddressEn(e.target.value)}
                maxLength={200}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="footer-ar">تذييل الفاتورة (عربي)</label>
              <input
                id="footer-ar"
                className="input"
                value={footerAr}
                onChange={(e) => setFooterAr(e.target.value)}
                placeholder="شكراً لزيارتكم"
                maxLength={160}
              />
            </div>
          </div>
        </div>

        {/* Where the trading day ends. The Z-report, the order numbering and the
            void-today guard all read this hour through public.business_date(), so
            a cart that closes at 01:30 keeps one shift = one day = one report. */}
        <div className="field mb-4">
          <label className="label" htmlFor="store-day-end">
            وقت انتهاء اليوم
          </label>
          <select
            id="store-day-end"
            className="input"
            value={dayEndHour}
            onChange={(e) => setDayEndHour(Number(e.target.value))}
            aria-describedby="store-day-end-hint"
          >
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {hourLabel(h)}
              </option>
            ))}
          </select>
          <p id="store-day-end-hint" className="hint">
            التقرير اليومي وترقيم الطلبات يبدون يوم جديد من هالساعة. اختر ساعة
            بعد آخر طلب ممكن — عربة تسكّر 1:30 تختار 3 صباحاً، فيبقى الشيفت كله في تقرير
            واحد.
          </p>
        </div>

        {/* Phase 3 — the wall clock of the pickup board. A ready number disappears
            after this many minutes; a food truck wants 5, a dine-in restaurant 20. */}
        <div className="field mb-4">
          <label className="label" htmlFor="store-ready-ttl">
            مدة بقاء الطلب الجاهز على شاشة الاستلام
          </label>
          <select
            id="store-ready-ttl"
            className="input"
            value={readyTtl}
            onChange={(e) => setReadyTtl(Number(e.target.value))}
            aria-describedby="store-ready-ttl-hint"
          >
            {Array.from(new Set([5, 10, 15, 20, 30, 45, 60, readyTtl]))
              .sort((a, b) => a - b)
              .map((m) => (
                <option key={m} value={m}>
                  {m} دقيقة
                </option>
              ))}
          </select>
          <p id="store-ready-ttl-hint" className="hint">
            بعد هذه المدة يختفي رقم الطلب من شاشة الاستلام وحدها — الطلب يبقى في سجلات
            المتجر. عربة طعام 5 دقائق، ومطعم صالة 20.
          </p>
        </div>

        {/* Phase 3 — the board's address. A public page nobody can find is a page that
            does not exist; the merchant needs the link to put it on the pickup TV. */}
        <div className="field mb-4">
          <span className="label">شاشة الاستلام (للتلفزيون)</span>
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="input flex-1"
              dir="ltr"
              readOnly
              value={`/${project.slug}/board`}
              aria-label="رابط شاشة الاستلام"
            />
            <Button variant="secondary" size="sm" onClick={copyBoardUrl} type="button">
              نسخ الرابط
            </Button>
            <a
              href={`/${project.slug}/board`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary btn-sm"
            >
              فتح
            </a>
          </div>
          <p className="hint">
            افتحه على تلفزيون أو تابلت في منطقة الاستلام — بلا تسجيل دخول، أرقام الطلبات
            فقط، ويحدّث نفسه كل ثوانٍ.
          </p>
        </div>

        {/* Phase 0: cash rounding. BHD's smallest coin is 5 fils, so a 0.333 bill
            is collected as 0.335 or 0.330 — the delta is stored per order and shown
            on the Z-report as its own line, never absorbed into revenue. */}
        <div className="mb-4 rounded-[var(--radius-md)] border border-[var(--color-border)] p-3">
          <div className="flex items-center justify-between gap-3 [&>div:first-child]:min-w-0">
            <div>
              <label htmlFor="store-rounding" className="text-sm font-semibold">
                تقريب النقد
              </label>
              <p className="text-caption text-[var(--color-text-secondary)]">
                يقرب إجمالي الفاتورة إلى أقرب خطوة نقدية. الفرق يُسجَّل على الطلب ويظهر سطراً في
                تقرير نهاية اليوم — لا يدخل الإيراد.
              </p>
            </div>
            <Toggle id="store-rounding" checked={roundingEnabled} onChange={setRoundingEnabled} />
          </div>

          {roundingEnabled && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="field">
                <label className="label" htmlFor="rounding-precision">
                  الخطوة
                </label>
                <select
                  id="rounding-precision"
                  className="input"
                  value={roundingPrecision}
                  onChange={(e) => setRoundingPrecision(Number(e.target.value))}
                >
                  <option value={0.005}>0.005 (نصف فلس)</option>
                  <option value={0.01}>0.010 (فلس)</option>
                  <option value={0.05}>0.050 (خمسة فلوس)</option>
                  <option value={0.1}>0.100 (مئة فلس)</option>
                </select>
              </div>
              <div className="field">
                <label className="label" htmlFor="rounding-mode">
                  الاتجاه
                </label>
                <select
                  id="rounding-mode"
                  className="input"
                  value={roundingMode}
                  onChange={(e) => setRoundingMode(e.target.value === 'up' ? 'up' : 'half_up')}
                >
                  <option value="half_up">أقرب خطوة (نصف لأعلى)</option>
                  <option value="up">لأعلى دائماً</option>
                </select>
              </div>
              <label className="flex min-h-12 items-center gap-2 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  checked={roundingOnlyCash}
                  onChange={(e) => setRoundingOnlyCash(e.target.checked)}
                  className="h-5 w-5"
                />
                على الدفع النقدي فقط — البطاقة تُخصم بالمبلغ بالضبط
              </label>
            </div>
          )}
        </div>

        {/* PROD-02a — opening hours in Asia/Bahrain. No periods = always open. */}
        <div className="mb-6">
          <h3 className="mb-1 text-sm font-semibold">ساعات العمل</h3>
          <p className="text-caption text-[var(--color-text-secondary)]">
            خارج هذه الساعات يُقفل الطلب (الطاولة والسيارة) وتبقى القائمة للتصفح. بلا فترات = المتجر مفتوح دائمًا.
          </p>
          <div className="mt-3 space-y-3">
            {openingPeriods.map((period, index) => (
              <div key={index} className="rounded-[var(--radius-md)] border border-[var(--color-border)] p-3">
                <div className="flex flex-wrap gap-x-1">
                  {DAY_SHORT.map((day, di) => (
                    <label key={di} className="inline-flex min-h-11 items-center gap-1.5 px-1 text-caption">
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        checked={period.days.includes(di)}
                        onChange={(e) =>
                          setOpeningPeriods((prev) =>
                            prev.map((p, i) =>
                              i === index
                                ? {
                                    ...p,
                                    days: e.target.checked
                                      ? [...new Set([...p.days, di])].sort((a, b) => a - b)
                                      : p.days.filter((d) => d !== di),
                                  }
                                : p
                            )
                          )
                        }
                      />
                      {day}
                    </label>
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 text-caption">
                    من
                    <input
                      type="time"
                      value={period.open}
                      onChange={(e) =>
                        setOpeningPeriods((prev) =>
                          prev.map((p, i) => (i === index ? { ...p, open: e.target.value } : p))
                        )
                      }
                      className="input min-h-11 w-auto px-2"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-caption">
                    إلى
                    <input
                      type="time"
                      value={period.close}
                      onChange={(e) =>
                        setOpeningPeriods((prev) =>
                          prev.map((p, i) => (i === index ? { ...p, close: e.target.value } : p))
                        )
                      }
                      className="input min-h-11 w-auto px-2"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setOpeningPeriods((prev) => prev.filter((_, i) => i !== index))}
                    className="btn btn-secondary btn-sm ms-auto"
                  >
                    حذف الفترة
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() =>
              setOpeningPeriods((prev) => [...prev, { days: [1, 2, 3, 4, 5], open: '09:00', close: '23:00' }])
            }
            className="btn btn-secondary btn-sm mt-3"
          >
            أضف فترة
          </button>
        </div>

        {/* The state the merchant actually uses at closing time: menu stays up,
            ordering stops. Replaces turning off 41 products by hand (F1). */}
        <div className="mb-4 flex items-center justify-between gap-3 [&>div:first-child]:min-w-0">
          <div>
            <label htmlFor="store-accepting" className="text-sm font-semibold">
              استقبال الطلبات
            </label>
            <p className="text-caption text-[var(--color-text-secondary)]">
              عند الإيقاف تبقى القائمة متاحة للتصفح، ويُرفض الطلب وطلب الفاتورة حتى تعيد تشغيله.
            </p>
          </div>
          <Toggle
            id="store-accepting"
            checked={isAcceptingOrders}
            onChange={setIsAcceptingOrders}
          />
        </div>

        <Button type="submit" disabled={loading}>
          {loading ? 'جاري الحفظ…' : 'حفظ التغييرات'}
        </Button>
        </form>
      </div>

      {confirmDeactivate && (
        <div
          className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="إيقاف المتجر"
          onClick={(e) => { if (e.target === e.currentTarget) setConfirmDeactivate(false); }}
          onKeyDown={(e) => { if (e.key === 'Escape') setConfirmDeactivate(false); }}
        >
          {/* audit T1 #20: the inner panel used onClick={stopPropagation} purely to survive the
              backdrop handler - a click handler on a non-interactive element that exists only to
              cancel another one. The backdrop now tests e.target instead, so it is gone. */}
          <div className="w-full max-w-xs rounded-[var(--radius-lg)] bg-[var(--color-surface)] p-5 text-center shadow-float">
            <div className="mb-3 mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-danger-tint)]">
              <span className="text-lg font-bold text-[var(--color-danger)]">!</span>
            </div>
            <p className="mb-1 text-sm font-bold">إيقاف المتجر؟</p>
            <p className="mb-5 text-xs text-[var(--color-text-secondary)]">
              القائمة العامة ستتوقف عن العملاء — روابط الطاولات و QR ما راح يفتحون المنيو حتى تعيد التشغيل.
            </p>
            <div className="flex gap-2">
              <Button
                variant="danger"
                block
                onClick={() => {
                  setIsActive(false);
                  setConfirmDeactivate(false);
                }}
              >
                نعم، إيقاف
              </Button>
              <Button variant="secondary" onClick={() => setConfirmDeactivate(false)}>
                رجوع
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}