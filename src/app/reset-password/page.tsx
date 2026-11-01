'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { AuthShell } from '@/components/ui/auth-shell';
import { Button } from '@/components/ui/button';

const backToLogin = (
  <Link href="/login" className="inline-flex min-h-11 items-center font-semibold text-[var(--color-accent)] hover:underline">
    العودة لتسجيل الدخول
  </Link>
);

export default function ResetPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'فشل إرسال رابط إعادة التعيين');
      } else {
        setDone(true);
      }
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <AuthShell
        title="تم الإرسال"
        subtitle="تحقّق من بريدك الإلكتروني"
      >
        <div className="flex flex-col items-center text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-success-tint)]">
            <CheckCircle2 className="h-6 w-6 text-[var(--color-success)]" aria-hidden="true" />
          </span>
          <p className="mt-3 text-small leading-7 text-[var(--color-text-secondary)]">
            إذا كان البريد الإلكتروني مسجلاً لدينا، ستتلقى رابط إعادة تعيين كلمة المرور.
          </p>
          <Button asChild size="lg" block className="mt-4">
            <Link href="/login">العودة لتسجيل الدخول</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="إعادة تعيين كلمة المرور"
      subtitle="أدخل بريدك الإلكتروني وسنرسل لك رابط إعادة التعيين"
      footer={backToLogin}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {error && (
          <p
            role="alert"
            className="rounded-[var(--radius-md)] border border-[var(--color-danger)]/20 bg-[var(--color-danger-tint)] px-3 py-2 text-small text-[var(--color-danger)]"
          >
            {error}
          </p>
        )}

        <div>
          <label className="label" htmlFor="email">البريد الإلكتروني</label>
          <input
            id="email"
            className="input"
            type="email"
            inputMode="email"
            autoComplete="email"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            dir="ltr"
          />
        </div>

        <Button type="submit" size="lg" block disabled={loading || !email.trim()}>
          {loading ? 'جاري الإرسال…' : 'إرسال رابط إعادة التعيين'}
        </Button>
      </form>
    </AuthShell>
  );
}
