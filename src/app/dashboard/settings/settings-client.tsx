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
import { useRouter } from 'next/navigation';

type FieldErrors = {
  name?: string;
  color?: string;
  iban?: string;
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
  // Phase 0: cash rounding. Off by default — a store that never enables it behaves
  // exactly as before, and the POS reads this policy at settlement, not from here.
  const [roundingEnabled, setRoundingEnabled] = useState(Boolean(rounding));
  const [roundingPrecision, setRoundingPrecision] = useState<number>(rounding?.precision ?? 0.05);
  const [roundingMode, setRoundingMode] = useState<'half_up' | 'up'>(
    rounding?.mode === 'up' ? 'up' : 'half_up'
  );
  const [roundingOnlyCash, setRoundingOnlyCash] = useState<boolean>(rounding?.onlyCash ?? true);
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
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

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
          iban: nextIban || null,
          day_end_hour: dayEndHour,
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
        {/* Push Notification Settings */}
        <PushNotificationManager projectId={projectId} />

        {/* Telegram Alert Settings */}
        <TelegramManager projectId={projectId} />

        {/* One button that proves both channels (F-18 follow-up, 2026-10-18) */}
        <NotificationsTest projectId={projectId} />

        {/* Per-staff notification channel prefs */}
        <NotificationPrefs projectId={projectId} />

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
              className="h-11 w-12 cursor-pointer rounded border border-[var(--color-border)]"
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

        <div className="mb-4 flex items-center justify-between gap-3">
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

        {/* Phase 0: cash rounding. BHD's smallest coin is 5 fils, so a 0.333 bill
            is collected as 0.335 or 0.330 — the delta is stored per order and shown
            on the Z-report as its own line, never absorbed into revenue. */}
        <div className="mb-4 rounded-[var(--radius-md)] border border-[var(--color-border)] p-3">
          <div className="flex items-center justify-between gap-3">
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
              <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-2">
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

        {/* The state the merchant actually uses at closing time: menu stays up,
            ordering stops. Replaces turning off 41 products by hand (F1). */}
        <div className="mb-4 flex items-center justify-between gap-3">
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
            <div className="mb-3 mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[var(--color-danger-tint)]">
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
