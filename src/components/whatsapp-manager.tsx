'use client';

import { useCallback, useEffect, useState } from 'react';
import { MessageCircle, Loader2, Trash2, TestTube2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

/**
 * Owner WhatsApp alerts: one number per project, used by the notifier for the
 * three owner-facing alerts (new order, bill request, waiter call). The test
 * button enqueues a REAL alert, so a green state means a phone buzzed.
 */

type WhatsappLink = {
  id: string;
  phone: string;
  created_at: string;
  last_delivery_at: string | null;
  last_error: string | null;
};

export function WhatsappManager({ projectId }: { projectId: string }) {
  const [links, setLinks] = useState<WhatsappLink[] | null>(null);
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const loadLinks = useCallback(async () => {
    try {
      const res = await fetch(`/api/whatsapp/link?projectId=${projectId}`);
      const data = (await res.json()) as { links?: WhatsappLink[] };
      setLinks(res.ok ? data.links ?? [] : []);
    } catch {
      setLinks([]);
    }
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await loadLinks();
      if (cancelled) return;
    })();
    return () => {
      cancelled = true;
    };
  }, [loadLinks]);

  // The worker stamps the link after sending; poll for a moment so the owner
  // sees the real outcome rather than "queued".
  useEffect(() => {
    if (!testing) return;
    const timer = setInterval(loadLinks, 3000);
    const stop = setTimeout(() => {
      setTesting(false);
      toast.success('تحقق من واتساب — لو ما وصل، أعد المحاولة بعد لحظات');
    }, 15000);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
  }, [testing, loadLinks]);

  async function save(withTest: boolean) {
    // Testing reuses the saved number: the input is empty once a link exists.
    const target = phone.trim() || links?.[0]?.phone || '';
    if (withTest) setTesting(true);
    else setSaving(true);
    try {
      const res = await fetch('/api/whatsapp/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, phone: target, test: withTest }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toast.error(data.error || 'تعذر حفظ الرقم');
        if (withTest) setTesting(false);
        return;
      }
      toast.success(withTest ? 'أُرسل التنبيه التجريبي' : 'تم حفظ الرقم');
      setPhone('');
      loadLinks();
    } catch {
      toast.error('تعذّر الاتصال');
      if (withTest) setTesting(false);
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    try {
      const res = await fetch('/api/whatsapp/link', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, id }),
      });
      if (!res.ok) {
        toast.error('فشل الحذف');
        return;
      }
      toast.success('تم إلغاء الرقم');
      loadLinks();
    } catch {
      toast.error('تعذّر الاتصال');
    }
  }

  const hasLink = Boolean(links && links.length > 0);

  return (
    <div className="card card-body">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-success-tint)] text-[var(--color-success)]">
          <MessageCircle className="h-5 w-5" />
        </div>
        <div className="flex-1">
          <p className="text-sm font-bold">تنبيهات واتساب</p>
          <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
            تنبيه على واتساب لكل طلب جديد، وطلب فاتورة، ونداء موظف — لرقمك أنت فقط
          </p>
        </div>
      </div>

      {hasLink && (
        <ul className="mt-3 space-y-2">
          {links!.map((l) => (
            <li
              key={l.id}
              className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] px-3 py-2"
            >
              <span className="flex min-w-0 items-center gap-2 text-sm">
                {l.last_error ? (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--color-danger)]" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--color-success)]" />
                )}
                <span dir="ltr" className="truncate font-semibold tabular-nums">
                  +{l.phone}
                </span>
              </span>
              <button
                type="button"
                aria-label="حذف الرقم"
                onClick={() => remove(l.id)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-danger-tint)] hover:text-[var(--color-danger)]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {links?.some((l) => l.last_error) && (
        <p className="mt-2 text-xs text-[var(--color-danger)]">
          آخر محاولة إرسال فشلت — تأكد من الرقم أو أعد الربط.
        </p>
      )}

      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <label className="flex-1">
          <span className="sr-only">رقم واتساب</span>
          <input
            type="tel"
            inputMode="tel"
            dir="ltr"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="97366399099"
            className="min-h-11 w-full rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-sm tabular-nums"
          />
        </label>
        <Button
          className="min-h-11"
          size="sm"
          onClick={() => save(false)}
          disabled={saving || phone.trim().length < 8}
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
          {hasLink ? 'استبدال الرقم' : 'حفظ الرقم'}
        </Button>
        {hasLink && (
          <Button
            className="min-h-11"
            size="sm"
            variant="secondary"
            onClick={() => save(true)}
            disabled={testing}
          >
            {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <TestTube2 className="h-4 w-4" />}
            تنبيه تجريبي
          </Button>
        )}
      </div>

      <p className="mt-2 text-xs text-[var(--color-text-muted)]">
        اكتب الرقم بالصيغة الدولية بدون + (مثال: 97366399099). الإشعارات تصل لرقمك فقط، ولا تُرسل
        للعملاء.
      </p>
    </div>
  );
}
