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
