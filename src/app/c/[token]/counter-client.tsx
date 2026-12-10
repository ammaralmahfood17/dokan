'use client';

// Phase 9 — the counter link (Wave 3). A cashier with no account: the token in the
// URL is the capability, and it can do exactly one thing — put a stamp on a card.
// Everything else (prices, orders, settings) is not reachable from here.
import { useCallback, useEffect, useState } from 'react';
import { Stamp } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { LOYALTY_TARGET, isValidPhone, normalisePhone } from '@/lib/loyalty';

type Info = { store_name: string; label: string | null };

export function CounterClient({ token }: { token: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [balance, setBalance] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const { data, error } = await supabase.rpc('counter_link_resolve', { p_token: token });
      if (cancelled) return;
      if (error) setInvalid(true);
      else setInfo(data as Info);
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const stamp = useCallback(async () => {
    if (!isValidPhone(phone)) {
      toast.error('رقم الجوال غير صحيح');
      return;
    }
    setBusy(true);
    const supabase = createClient();
    try {
      const { data, error } = await supabase.rpc('counter_stamp', {
        p_token: token,
        p_phone: normalisePhone(phone),
        p_name: name.trim() || null,
      });
      if (error) {
        if (error.message.includes('LINK_INVALID')) setInvalid(true);
        else if (error.message.includes('LINK_RATE_LIMITED')) toast.error('تجاوزت حدّ الأختام لهذا اليوم');
        else if (error.message.includes('INVALID_PHONE')) toast.error('رقم الجوال غير صحيح');
        else toast.error('ما قدرنا نسجّل الختم');
        return;
      }
      const next = Number((data as { balance?: number } | null)?.balance ?? 0);
      setBalance(next);
      toast.success(`تم الختم — ${next} من ${LOYALTY_TARGET}`);
      setName('');
    } catch {
      toast.error('تعذّر الاتصال');
    } finally {
      setBusy(false);
    }
  }, [name, phone, token]);

  if (invalid) {
    return (
      <div className="min-h-dvh bg-[var(--color-bg)] px-4 py-16 text-center">
        <h1 className="text-h2 font-bold">الرابط غير صالح</h1>
        <p className="mt-2 text-small text-[var(--color-text-secondary)]">
          انتهت صلاحية الرابط أو ألغاه صاحب المحل. اطلب رابطًا جديدًا من الإعدادات.
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[var(--color-bg)] px-4 py-8">
      <div className="mx-auto w-full max-w-md">
        <p className="text-caption text-[var(--color-text-tertiary)]">كاشير — {info?.store_name ?? '…'}</p>
        <h1 className="mt-1 text-h2 font-bold">ختم بطاقة</h1>
        <p className="mt-1 text-caption text-[var(--color-text-secondary)]">
          اكتب رقم جوال الزبون واضغط ختم. هذا الرابط لا يفتح الأسعار ولا الطلبات.
        </p>

        <div className="card mt-5 space-y-3">
          <div className="field">
            <label className="label" htmlFor="counter-phone">رقم الجوال</label>
            <input
              id="counter-phone"
              className="input"
              dir="ltr"
              inputMode="tel"
              placeholder="35551234"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="counter-name">الاسم (اختياري)</label>
            <input
              id="counter-name"
              className="input"
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <Button variant="primary" className="w-full" onClick={() => void stamp()} disabled={busy}>
            <Stamp className="h-4 w-4" aria-hidden="true" />
            {busy ? 'جارٍ…' : 'ختم'}
          </Button>
          {balance !== null && (
            <p className="text-center text-label font-semibold text-[var(--color-text)]">
              رصيد هذا الرقم: {balance} من {LOYALTY_TARGET}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
