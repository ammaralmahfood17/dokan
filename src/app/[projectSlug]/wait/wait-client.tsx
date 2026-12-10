'use client';

// Phase 8 — the customer's side of the queue (Wave 2). They join with a phone and a
// party size, get a link they can reopen, and see their place. No account, no app:
// the same rule as the menu.
import { useCallback, useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { isValidPhone, normalisePhone } from '@/lib/loyalty';
import {
  WAIT_STATUS_LABEL,
  isValidPartySize,
  positionLabel,
  waitLink,
  type WaitStatus,
} from '@/lib/waitlist';

type Joined = { token: string; status: WaitStatus; party_size: number; ahead: number };

export function WaitClient({ slug, storeName }: { slug: string; storeName: string }) {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [party, setParty] = useState('2');
  const [busy, setBusy] = useState(false);
  const [entry, setEntry] = useState<Joined | null>(null);
  const [ahead, setAhead] = useState<number | null>(null);
  const [status, setStatus] = useState<WaitStatus>('waiting');

  // Reopening the link is the whole point of the token: the customer comes back to
  // the same page after a walk and still sees their place.
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('t');
    if (!token) return;
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const { data, error } = await supabase.rpc('waitlist_status', { p_token: token });
      if (cancelled || error) return;
      const row = data as { status: WaitStatus; party_size: number; position: number | null };
      setEntry({ token, status: row.status, party_size: row.party_size, ahead: row.position ?? 0 });
      setStatus(row.status);
      setAhead(row.position ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Poll while the page is open: the shop calls people from a screen, not from chat.
  useEffect(() => {
    if (!entry) return;
    let cancelled = false;
    const tick = async () => {
      const supabase = createClient();
      const { data, error } = await supabase.rpc('waitlist_status', { p_token: entry.token });
      if (cancelled || error) return;
      const row = data as { status: WaitStatus; position: number | null };
      setStatus(row.status);
      setAhead(row.position ?? null);
    };
    const id = setInterval(() => void tick(), 15000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [entry]);

  const join = useCallback(async () => {
    if (!isValidPhone(phone)) {
      toast.error('رقم الجوال غير صحيح');
      return;
    }
    if (!isValidPartySize(party)) {
      toast.error('عدد الأشخاص بين 1 و30');
      return;
    }
    setBusy(true);
    const supabase = createClient();
    try {
      const { data, error } = await supabase.rpc('waitlist_join', {
        p_slug: slug,
        p_phone: normalisePhone(phone),
        p_name: name.trim() || null,
        p_party_size: Number(party),
      });
      if (error) {
        if (error.message.includes('WAITLIST_FULL')) toast.error('قائمة الانتظار ممتلئة الآن');
        else if (error.message.includes('INVALID_PARTY_SIZE')) toast.error('عدد الأشخاص بين 1 و30');
        else if (error.message.includes('INVALID_PHONE')) toast.error('رقم الجوال غير صحيح');
        else if (error.message.includes('STORE_NOT_AVAILABLE')) toast.error('المحل غير متاح الآن');
        else toast.error('ما قدرنا نسجّلك — حاول مرة ثانية');
        return;
      }
      const row = data as Joined;
      setEntry(row);
      setStatus(row.status);
      setAhead(row.ahead);
      window.history.replaceState(null, '', waitLink(slug, row.token));
      toast.success('تم تسجيلك في القائمة');
    } catch {
      toast.error('تعذّر الاتصال');
    } finally {
      setBusy(false);
    }
  }, [name, party, phone, slug]);

  const leave = useCallback(async () => {
    if (!entry) return;
    const supabase = createClient();
    const { error } = await supabase.rpc('waitlist_leave', { p_token: entry.token });
    if (error) {
      toast.error('ما قدرنا نلغي الدور');
      return;
    }
    setStatus('cancelled');
    toast.success('أُلغى دورك');
  }, [entry]);

  if (!entry) {
    return (
      <div className="min-h-dvh bg-[var(--color-bg)] px-4 py-8">
        <div className="mx-auto w-full max-w-md">
          <h1 className="text-h2 font-bold">قائمة الانتظار</h1>
          <p className="mt-1 text-small text-[var(--color-text-secondary)]">
            سجّل رقمك وتابع دورك من جوالك — {storeName}
          </p>
          <div className="card mt-5 space-y-3">
            <div className="field">
              <label className="label" htmlFor="wait-phone">رقم الجوال</label>
              <input
                id="wait-phone"
                className="input"
                dir="ltr"
                inputMode="tel"
                placeholder="35551234"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="field">
                <label className="label" htmlFor="wait-name">الاسم (اختياري)</label>
                <input
                  id="wait-name"
                  className="input"
                  maxLength={40}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="label" htmlFor="wait-party">عدد الأشخاص</label>
                <input
                  id="wait-party"
                  className="input"
                  dir="ltr"
                  inputMode="numeric"
                  value={party}
                  onChange={(e) => setParty(e.target.value)}
                />
              </div>
            </div>
            <Button variant="primary" className="w-full" onClick={() => void join()} disabled={busy}>
              <Users className="h-4 w-4" aria-hidden="true" />
              {busy ? 'جارٍ…' : 'انضم للقائمة'}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[var(--color-bg)] px-4 py-8">
      <div className="mx-auto w-full max-w-md text-center">
        <p className="text-small text-[var(--color-text-secondary)]">{storeName}</p>
        <h1 className="mt-1 text-h1 font-bold">{WAIT_STATUS_LABEL[status]}</h1>
        {status === 'waiting' && ahead !== null && (
          <p className="mt-2 text-body text-[var(--color-text)]">{positionLabel(ahead)}</p>
        )}
        <p className="mt-3 text-caption text-[var(--color-text-tertiary)]">
          صفحتك تتحدّث تلقائيًا كل 15 ثانية. احفظ الرابط لتعود له.
        </p>
        <div className="mt-6 flex flex-col gap-2">
          <Button variant="secondary" onClick={() => void leave()} disabled={status !== 'waiting' && status !== 'called'}>
            إلغاء الدور
          </Button>
        </div>
      </div>
    </div>
  );
}