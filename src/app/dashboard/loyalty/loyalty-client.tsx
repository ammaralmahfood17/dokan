'use client';

// Phase 6 — the counter's stamp card. The cashier types the phone once; the stamp is a
// ledger row. Everything that can be refused is refused by the RPC (a missing card, an
// insufficient balance, a bad number), so this screen only translates codes into Arabic
// and shows the result.

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Check, Gift, Stamp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { LOYALTY_TARGET, isValidPhone, normalisePhone, rewardProgress } from '@/lib/loyalty';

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
  projectSlug,
  siteUrl,
  initialEvents,
}: {
  projectId: string;
  projectSlug: string;
  siteUrl: string;
  initialEvents: LoyaltyEventRow[];
}) {
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<'stamp' | 'redeem' | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  // PROD-05 — the read-only card link/QR a cashier hands to one customer.
  const [cardLink, setCardLink] = useState<string | null>(null);
  const [cardQr, setCardQr] = useState<string | null>(null);
  const [cardBusy, setCardBusy] = useState<'issue' | 'revoke' | null>(null);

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

  /** Issue (or re-issue) the customer's card link. The token comes back once. */
  const issueCard = useCallback(async () => {
    if (!isValidPhone(phone)) {
      toast.error('رقم الجوال غير صحيح');
      return;
    }
    setCardBusy('issue');
    const supabase = createClient();
    try {
      const { data, error } = await supabase.rpc('loyalty_issue_card_token', {
        p_project_id: projectId,
        p_phone: normalisePhone(phone),
      });
      if (error) {
        toast.error(
          error.message.includes('CUSTOMER_NOT_FOUND')
            ? 'لا توجد بطاقة لهذا الرقم — اختم أول ختم ثم أصدر الرابط'
            : 'ما قدرنا نصدر الرابط'
        );
        return;
      }
      const token = (data as { token?: string } | null)?.token;
      if (!token) {
        toast.error('ما قدرنا نصدر الرابط');
        return;
      }
      const link = `${siteUrl}/${projectSlug}/loyalty/${token}`;
      setCardLink(link);
      try {
        const QRCode = (await import('qrcode')).default;
        setCardQr(
          // No colour options: the default black-on-white QR is what scanners like,
          // and a hard-coded hex here would be a design-gate violation.
          await QRCode.toDataURL(link, { width: 280, margin: 2 })
        );
      } catch {
        setCardQr(null);
      }
    } catch {
      toast.error('تعذّر الاتصال');
    } finally {
      setCardBusy(null);
    }
  }, [phone, projectId, projectSlug, siteUrl]);

  const revokeCard = useCallback(async () => {
    setCardBusy('revoke');
    const supabase = createClient();
    try {
      const { error } = await supabase.rpc('loyalty_revoke_card_token', {
        p_project_id: projectId,
        p_phone: normalisePhone(phone),
      });
      if (error) {
        toast.error('ما قدرنا نلغي الرابط');
        return;
      }
      setCardLink(null);
      setCardQr(null);
      toast.success('انلغى الرابط — البطاقة القديمة ما تفتح');
    } catch {
      toast.error('تعذّر الاتصال');
    } finally {
      setCardBusy(null);
    }
  }, [phone, projectId]);

  const progress = rewardProgress(balance ?? 0);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>بطاقة الولاء</h1>
          <p>ختم لكل طلب، و{LOYALTY_TARGET} أختام = مكافأة. الرقم هو البطاقة — بلا تطبيق ولا حساب.</p>
        </div>
      </div>

      <div className="card card-body mb-4">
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
            <p className="mb-3 text-h3 font-bold text-[var(--color-text)]">
              رصيد هذا الرقم: {balance} ختم
              {progress.ready ? ' — المكافأة جاهزة' : ` — باقي ${progress.remaining}`}
            </p>
            <div className="grid grid-cols-5 justify-items-center gap-3" aria-hidden="true">
              {Array.from({ length: LOYALTY_TARGET }, (_, i) => (
                <span
                  key={i}
                  className={`flex h-12 w-12 items-center justify-center rounded-full border text-caption font-bold ${
                    i < progress.filled
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white'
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

      {/* PROD-05 — a read-only link/QR the cashier gives one customer. */}
      <section className="card card-body mb-4" aria-label="رابط بطاقة الزبون">
        <h2 className="mb-1 text-h3 font-bold">بطاقة الزبون (رابط للعرض فقط)</h2>
        <p className="mb-3 text-caption text-[var(--color-text-secondary)]">
          يعطيه الكاشير للزبون — يفتح أختامه فقط. الختم واستبدال المكافأة يبقون عند الكاشير.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => void issueCard()}
            disabled={cardBusy !== null || !isValidPhone(phone)}
          >
            {cardBusy === 'issue' ? 'جارٍ…' : cardLink ? 'أصدر رابطًا جديدًا' : 'أصدر رابط البطاقة'}
          </Button>
          {cardLink ? (
            <Button variant="ghost" onClick={() => void revokeCard()} disabled={cardBusy !== null}>
              {cardBusy === 'revoke' ? 'جارٍ…' : 'إلغاء الرابط'}
            </Button>
          ) : null}
        </div>
        {cardLink ? (
          <div className="mt-3 flex flex-wrap items-start gap-3">
            {cardQr ? (
              // eslint-disable-next-line @next/next/no-img-element -- data: URL generated in the browser
              <img
                src={cardQr}
                alt="رمز QR لبطاقة الولاء"
                width={112}
                height={112}
                className="h-28 w-28 rounded-[var(--radius-md)] border border-[var(--color-border)]"
              />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="break-all text-caption text-[var(--color-text-secondary)]" dir="ltr">
                {cardLink}
              </p>
              <button
                type="button"
                onClick={() => void navigator.clipboard.writeText(cardLink).then(() => toast.success('نسخنا الرابط'))}
                className="btn btn-ghost btn-sm mt-1 min-h-[44px]"
              >
                نسخ الرابط
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <section className="card card-body" aria-label="آخر عمليات الولاء">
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
