'use client';

// Phase 6 — the counter's stamp card. The cashier types the phone once; the stamp is a
// ledger row. Everything that can be refused is refused by the RPC (a missing card, an
// insufficient balance, a bad number), so this screen only translates codes into Arabic
// and shows the result.

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Check, Gift, Package, Stamp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import {
  GIFT_MAX_STAMPS,
  LOYALTY_TARGET,
  isValidGiftCode,
  isValidPhone,
  normalisePhone,
  parseGiftStamps,
  rewardProgress,
} from '@/lib/loyalty';

type PackageRow = {
  id: string;
  name: string;
  price: number;
  credits: number;
  is_active: boolean;
};

export type LoyaltyEventRow = {
  id: string;
  kind: 'earn' | 'redeem' | 'adjust';
  stamps: number;
  note: string | null;
  created_at: string;
  customers: { phone: string; name: string | null } | null;
};

const KIND_LABEL: Record<LoyaltyEventRow['kind'], string> = {
  earn: 'ختم',
  redeem: 'استبدال مكافأة',
  adjust: 'تعديل',
};

export function LoyaltyClient({
  projectId,
  initialEvents,
}: {
  projectId: string;
  initialEvents: LoyaltyEventRow[];
}) {
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<'stamp' | 'redeem' | null>(null);
  const [balance, setBalance] = useState<number | null>(null);

  // Phase 7 — gifts and prepaid packages (Wave 1). Same screen, because the same
  // cashier does all of it at the same counter.
  const [giftStamps, setGiftStamps] = useState('1');
  const [giftCode, setGiftCode] = useState<string | null>(null);
  const [claimCode, setClaimCode] = useState('');
  const [claimPhone, setClaimPhone] = useState('');
  const [giftBusy, setGiftBusy] = useState<'create' | 'claim' | null>(null);
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [packageId, setPackageId] = useState('');
  const [packagePhone, setPackagePhone] = useState('');
  const [pkgBusy, setPkgBusy] = useState<'sell' | 'redeem' | null>(null);
  const [pkgName, setPkgName] = useState('');
  const [pkgPrice, setPkgPrice] = useState('');
  const [pkgCredits, setPkgCredits] = useState('10');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const { data } = await supabase
        .from('prepaid_packages')
        .select('id, name, price, credits, is_active')
        .eq('project_id', projectId)
        .eq('is_active', true)
        .order('sort_order');
      if (!cancelled) setPackages((data ?? []) as PackageRow[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const run = useCallback(
    async (mode: 'stamp' | 'redeem') => {
      const digits = normalisePhone(phone);
      if (!isValidPhone(phone)) {
        toast.error('رقم الجوال غير صحيح');
        return;
      }
      setBusy(mode);
      const supabase = createClient();
      try {
        const { data, error } =
          mode === 'stamp'
            ? await supabase.rpc('loyalty_add_stamp', {
                p_project_id: projectId,
                p_phone: digits,
                p_name: name.trim() || null,
              })
            : await supabase.rpc('loyalty_redeem', {
                p_project_id: projectId,
                p_phone: digits,
              });

        if (error) {
          const code = error.message;
          if (code.includes('CUSTOMER_NOT_FOUND')) toast.error('لا توجد بطاقة لهذا الرقم');
          else if (code.includes('INSUFFICIENT_STAMPS')) toast.error('الأختام غير كافية للمكافأة');
          else if (code.includes('not authorized')) toast.error('لا تملك صلاحية هذه العملية');
          else if (code.includes('INVALID_PHONE')) toast.error('رقم الجوال غير صحيح');
          else toast.error('ما قدرنا نسجّل العملية — حاول مرة ثانية');
          return;
        }

        const next = Number((data as { balance?: number } | null)?.balance ?? 0);
        setBalance(next);
        toast.success(
          mode === 'stamp'
            ? `تم الختم — الرصيد ${next} من ${LOYALTY_TARGET}`
            : `تم الاستبدال — بقي ${next} ختم`
        );
        setName('');
        router.refresh();
      } catch {
        toast.error('تعذّر الاتصال');
      } finally {
        setBusy(null);
      }
    },
    [name, phone, projectId, router]
  );

  const progress = rewardProgress(balance ?? 0);

  /** Codes the RPCs raise → the sentence the cashier reads out. */
  const giftError = (message: string) => {
    if (message.includes('CUSTOMER_NOT_FOUND')) return 'لا توجد بطاقة لهذا الرقم';
    if (message.includes('INSUFFICIENT_STAMPS')) return 'الأختام غير كافية لهذه الهدية';
    if (message.includes('GIFT_NOT_FOUND')) return 'رمز الهدية غير موجود';
    if (message.includes('GIFT_ALREADY_CLAIMED')) return 'هذه الهدية استُلمت من قبل';
    if (message.includes('GIFT_EXPIRED')) return 'انتهت صلاحية الهدية';
    if (message.includes('GIFT_BAD_CODE')) return 'رمز الهدية يجب أن يكون 6 أرقام';
    if (message.includes('GIFT_BAD_AMOUNT')) return `عدد الأختام بين 1 و${GIFT_MAX_STAMPS}`;
    if (message.includes('not authorized')) return 'لا تملك صلاحية هذه العملية';
    return 'ما قدرنا نسجّل العملية — حاول مرة ثانية';
  };

  async function createGift() {
    if (!isValidPhone(phone)) {
      toast.error('رقم جوال الزبون غير صحيح');
      return;
    }
    const stamps = parseGiftStamps(giftStamps);
    if (stamps === null) {
      toast.error(`عدد الأختام بين 1 و${GIFT_MAX_STAMPS}`);
      return;
    }
    setGiftBusy('create');
    const supabase = createClient();
    try {
      const { data, error } = await supabase.rpc('loyalty_gift_create', {
        p_project_id: projectId,
        p_phone: normalisePhone(phone),
        p_stamps: stamps,
        p_note: null,
      });
      if (error) {
        toast.error(giftError(error.message));
        return;
      }
      const code = String((data as { code?: string } | null)?.code ?? '');
      setGiftCode(code);
      setClaimCode(code);
      setBalance(Number((data as { balance?: number } | null)?.balance ?? 0));
      toast.success(`تم إنشاء هدية — الرمز ${code}`);
      router.refresh();
    } catch {
      toast.error('تعذّر الاتصال');
    } finally {
      setGiftBusy(null);
    }
  }

  async function claimGift() {
    if (!isValidGiftCode(claimCode)) {
      toast.error('رمز الهدية يجب أن يكون 6 أرقام');
      return;
    }
    if (!isValidPhone(claimPhone)) {
      toast.error('رقم جوال المستلم غير صحيح');
      return;
    }
    setGiftBusy('claim');
    const supabase = createClient();
    try {
      const { data, error } = await supabase.rpc('loyalty_gift_claim', {
        p_project_id: projectId,
        p_code: claimCode.trim(),
        p_phone: normalisePhone(claimPhone),
      });
      if (error) {
        toast.error(giftError(error.message));
        return;
      }
      const next = Number((data as { balance?: number } | null)?.balance ?? 0);
      toast.success(`تم استلام الهدية — رصيد المستلم ${next} ختم`);
      setClaimCode('');
      setClaimPhone('');
      setGiftCode(null);
      router.refresh();
    } catch {
      toast.error('تعذّر الاتصال');
    } finally {
      setGiftBusy(null);
    }
  }

  async function createPackage() {
    const name = pkgName.trim();
    const price = Number(pkgPrice);
    const credits = Number(pkgCredits);
    if (name.length < 1) {
      toast.error('اكتب اسم الباقة');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      toast.error('سعر الباقة غير صحيح');
      return;
    }
    if (!Number.isInteger(credits) || credits < 1 || credits > 1000) {
      toast.error('عدد الاستخدامات بين 1 و1000');
      return;
    }
    const supabase = createClient();
    const { data, error } = await supabase
      .from('prepaid_packages')
      .insert({ project_id: projectId, name, price, credits })
      .select('id, name, price, credits, is_active')
      .single();
    if (error) {
      toast.error('ما قدرنا نضيف الباقة');
      return;
    }
    setPackages((prev) => [...prev, data as PackageRow]);
    setPackageId((data as PackageRow).id);
    setPkgName('');
    setPkgPrice('');
    toast.success('أُضيفت الباقة');
  }

  async function packageAction(mode: 'sell' | 'redeem') {
    if (!packageId) {
      toast.error('اختر الباقة أولًا');
      return;
    }
    if (!isValidPhone(packagePhone)) {
      toast.error('رقم جوال الزبون غير صحيح');
      return;
    }
    setPkgBusy(mode);
    const supabase = createClient();
    try {
      const { data, error } = await supabase.rpc(
        mode === 'sell' ? 'prepaid_sell' : 'prepaid_redeem',
        {
          p_project_id: projectId,
          p_phone: normalisePhone(packagePhone),
          p_package_id: packageId,
        }
      );
      if (error) {
        if (error.message.includes('NO_CREDITS_LEFT')) toast.error('ما بقي رصيد في هذه الباقة');
        else if (error.message.includes('PACKAGE_NOT_FOUND')) toast.error('الباقة غير متاحة');
        else if (error.message.includes('CUSTOMER_NOT_FOUND')) toast.error('لا توجد بطاقة لهذا الرقم');
        else toast.error(giftError(error.message));
        return;
      }
      const next = Number((data as { credits?: number } | null)?.credits ?? 0);
      toast.success(
        mode === 'sell' ? `تم بيع الباقة — رصيد ${next}` : `تم الاستخدام — بقي ${next}`
      );
      router.refresh();
    } catch {
      toast.error('تعذّر الاتصال');
    } finally {
      setPkgBusy(null);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>بطاقة الولاء</h1>
          <p>ختم لكل طلب، و{LOYALTY_TARGET} أختام = مكافأة. الرقم هو البطاقة — بلا تطبيق ولا حساب.</p>
        </div>
      </div>

      <div className="card mb-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
          <div className="field">
            <label className="label" htmlFor="loyalty-phone">
              رقم جوال الزبون
            </label>
            <input
              id="loyalty-phone"
              className="input"
              dir="ltr"
              inputMode="tel"
              placeholder="35551234"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="loyalty-name">
              الاسم (اختياري)
            </label>
            <input
              id="loyalty-name"
              className="input"
              placeholder="أبو محمد"
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <Button variant="primary" onClick={() => void run('stamp')} disabled={busy !== null}>
            <Stamp className="h-4 w-4" aria-hidden="true" />
            {busy === 'stamp' ? 'جارٍ…' : 'ختم'}
          </Button>
          <Button
            variant="secondary"
            onClick={() => void run('redeem')}
            disabled={busy !== null || !isValidPhone(phone)}
          >
            <Gift className="h-4 w-4" aria-hidden="true" />
            {busy === 'redeem' ? 'جارٍ…' : 'استبدال المكافأة'}
          </Button>
        </div>

        {/* The card itself: ten boxes, because «4 من 10» is a number and four filled
            boxes is a card the customer recognises from the paper version. */}
        {balance !== null && (
          <div className="mt-4 border-t border-[var(--color-border)] pt-3">
            <p className="mb-2 text-caption font-semibold text-[var(--color-text-secondary)]">
              رصيد هذا الرقم: {balance} ختم
              {progress.ready ? ' — المكافأة جاهزة' : ` — باقي ${progress.remaining}`}
            </p>
            <div className="flex flex-wrap gap-1.5" aria-hidden="true">
              {Array.from({ length: LOYALTY_TARGET }, (_, i) => (
                <span
                  key={i}
                  className={`flex h-8 w-8 items-center justify-center rounded-full border text-caption font-bold ${
                    i < progress.filled
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                      : 'border-[var(--color-border-strong)] text-[var(--color-text-tertiary)]'
                  }`}
                >
                  {i < progress.filled ? <Check className="h-4 w-4" aria-hidden="true" /> : i + 1}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <section className="card mb-4" aria-label="هدية أختام">
        <h2 className="mb-1 text-h3 font-bold">هدية أختام</h2>
        <p className="mb-3 text-caption text-[var(--color-text-secondary)]">
          الزبون يهدي أختامه لصديق: تُخصم الآن من بطاقته، ويستلمها الصديق برمز من 6 أرقام عند
          الكاشير. الهدية تنتهي بعد 30 يومًا وتُستخدم مرة واحدة.
        </p>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <div className="field">
            <label className="label" htmlFor="gift-stamps">
              عدد الأختام (1–{GIFT_MAX_STAMPS})
            </label>
            <input
              id="gift-stamps"
              className="input"
              dir="ltr"
              inputMode="numeric"
              value={giftStamps}
              onChange={(e) => setGiftStamps(e.target.value)}
            />
          </div>
          <Button variant="secondary" onClick={() => void createGift()} disabled={giftBusy !== null}>
            <Gift className="h-4 w-4" aria-hidden="true" />
            {giftBusy === 'create' ? 'جارٍ…' : 'إنشاء هدية من رقم الزبون أعلاه'}
          </Button>
        </div>

        {giftCode && (
          <p className="mt-3 rounded-[var(--radius-md)] bg-[var(--color-surface-sunken)] px-3 py-2 text-center">
            <span className="text-caption text-[var(--color-text-secondary)]">رمز الهدية</span>{' '}
            <span className="font-mono text-h3 font-bold tracking-[0.3em]" dir="ltr">
              {giftCode}
            </span>
          </p>
        )}

        <div className="mt-4 grid gap-3 border-t border-[var(--color-border)] pt-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div className="field">
            <label className="label" htmlFor="claim-code">رمز الهدية</label>
            <input
              id="claim-code"
              className="input font-mono"
              dir="ltr"
              inputMode="numeric"
              maxLength={6}
              placeholder="123456"
              value={claimCode}
              onChange={(e) => setClaimCode(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="claim-phone">جوال المستلم</label>
            <input
              id="claim-phone"
              className="input"
              dir="ltr"
              inputMode="tel"
              placeholder="39998877"
              value={claimPhone}
              onChange={(e) => setClaimPhone(e.target.value)}
            />
          </div>
          <Button
            variant="primary"
            onClick={() => void claimGift()}
            disabled={giftBusy !== null || !isValidGiftCode(claimCode) || !isValidPhone(claimPhone)}
          >
            {giftBusy === 'claim' ? 'جارٍ…' : 'استلام الهدية'}
          </Button>
        </div>
      </section>

      <section className="card mb-4" aria-label="الباقات المدفوعة مسبقًا">
        <h2 className="mb-1 text-h3 font-bold">الباقات المدفوعة مسبقًا</h2>
        <p className="mb-3 text-caption text-[var(--color-text-secondary)]">
          «30 وجبة» أو «10 أكواب»: الزبون يدفع مرة واحدة، والرصيد ينقص مع كل استخدام. كل بيع
          واستخدام يُسجَّل كسطر — لا رقم يُعدَّل يدويًا.
        </p>

        {packages.length === 0 ? (
          <p className="mb-3 text-label text-[var(--color-text-tertiary)]">
            ما فيه باقات بعد — أضف أول باقة من تحت ويظهر عند الكاشير.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
            <div className="field">
              <label className="label" htmlFor="pkg-select">الباقة</label>
              <select
                id="pkg-select"
                className="select"
                value={packageId}
                onChange={(e) => setPackageId(e.target.value)}
              >
                <option value="">اختر…</option>
                {packages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {p.credits} استخدام
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor="pkg-phone">جوال الزبون</label>
              <input
                id="pkg-phone"
                className="input"
                dir="ltr"
                inputMode="tel"
                placeholder="35551234"
                value={packagePhone}
                onChange={(e) => setPackagePhone(e.target.value)}
              />
            </div>
            <Button
              variant="primary"
              onClick={() => void packageAction('sell')}
              disabled={pkgBusy !== null || !packageId || !isValidPhone(packagePhone)}
            >
              <Package className="h-4 w-4" aria-hidden="true" />
              {pkgBusy === 'sell' ? 'جارٍ…' : 'بيع'}
            </Button>
            <Button
              variant="secondary"
              onClick={() => void packageAction('redeem')}
              disabled={pkgBusy !== null || !packageId || !isValidPhone(packagePhone)}
            >
              {pkgBusy === 'redeem' ? 'جارٍ…' : 'استخدام واحد'}
            </Button>
          </div>
        )}

        <div className="mt-4 grid gap-3 border-t border-[var(--color-border)] pt-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
          <div className="field">
            <label className="label" htmlFor="pkg-name">باقة جديدة</label>
            <input
              id="pkg-name"
              className="input"
              placeholder="30 وجبة"
              maxLength={60}
              value={pkgName}
              onChange={(e) => setPkgName(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="pkg-price">السعر</label>
            <input
              id="pkg-price"
              className="input"
              dir="ltr"
              inputMode="decimal"
              placeholder="15.000"
              value={pkgPrice}
              onChange={(e) => setPkgPrice(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="pkg-credits">الاستخدامات</label>
            <input
              id="pkg-credits"
              className="input"
              dir="ltr"
              inputMode="numeric"
              value={pkgCredits}
              onChange={(e) => setPkgCredits(e.target.value)}
            />
          </div>
          <Button variant="secondary" onClick={() => void createPackage()}>
            إضافة الباقة
          </Button>
        </div>
      </section>

      <section className="card" aria-label="آخر عمليات الولاء">
        <h2 className="mb-3 text-h3 font-bold">آخر العمليات</h2>
        {initialEvents.length === 0 ? (
          <p className="text-label text-[var(--color-text-tertiary)]">
            لا عمليات بعد — أول ختم يظهر هنا.
          </p>
        ) : (
          <ul className="list-none divide-y divide-[var(--color-border)] p-0">
            {initialEvents.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="text-label font-semibold text-[var(--color-text)]">
                    {e.customers?.name || 'زبون'}{' '}
                    <span className="font-mono text-caption text-[var(--color-text-secondary)]" dir="ltr">
                      {e.customers?.phone ?? ''}
                    </span>
                  </p>
                  <p className="text-caption text-[var(--color-text-tertiary)]">
                    {KIND_LABEL[e.kind]} ·{' '}
                    {new Date(e.created_at).toLocaleString('en-GB', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'Asia/Bahrain',
                    })}
                  </p>
                </div>
                <span
                  className={`shrink-0 font-mono text-label font-bold tabular-nums ${
                    e.stamps > 0 ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'
                  }`}
                  dir="ltr"
                >
                  {e.stamps > 0 ? `+${e.stamps}` : e.stamps}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
