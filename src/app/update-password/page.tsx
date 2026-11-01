'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { AuthShell } from '@/components/ui/auth-shell';
import { Button } from '@/components/ui/button';
// A NEW password must meet the current floor (audit T2 #2); the constant is the same one the
// API enforces, so the hint and the client check cannot drift from the server rule.
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '@/lib/password-policy';
import { CheckCircle2, Eye, EyeOff } from 'lucide-react';
import Link from 'next/link';

export default function UpdatePasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  // FIX-S-007: إظهار/إخفاء كلمة المرور
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    // Recovery flow lands here with the session in the URL FRAGMENT
    // (#access_token=...). createBrowserClient (PKCE/cookie storage) does
    // NOT auto-parse that fragment for recovery links, so parse it manually:
    // setSession writes the cookies via the ssr client, then proceed.
    const supabase = createClient();
    const hash = window.location.hash.substring(1);
    const params = new URLSearchParams(hash);
    const accessToken = params.get('access_token');

    if (accessToken) {
      supabase.auth
        .setSession({
          access_token: accessToken,
          refresh_token: params.get('refresh_token') ?? '',
        })
        .then(({ data, error }) => {
          if (error || !data.session) {
            router.replace('/login');
            return;
          }
          // Clear the fragment so the tokens don't linger in the address bar.
          window.history.replaceState(null, '', '/update-password');
          setChecking(false);
        });
      return;
    }

    // Normal path: user already has a session cookie (e.g. direct visit).
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session) {
        router.replace('/login');
        return;
      }
      setChecking(false);
    });
  }, [router]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    // A NEW password must meet the current floor (audit T2 #2). Login deliberately does not.
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`كلمة المرور يجب أن تكون ${MIN_PASSWORD_LENGTH} أحرف على الأقل`);
      return;
    }
    if (password !== confirm) {
      setError('كلمة المرور غير متطابقة');
      return;
    }

    setLoading(true);
    setError(null);

    const supabase = createClient();
    const { error: updateError } = await supabase.auth.updateUser({
      password,
    });

    setLoading(false);

    if (updateError) {
      setError(updateError.message || 'فشل تحديث كلمة المرور');
      return;
    }

    setDone(true);
    setTimeout(() => router.push('/dashboard'), 3000);
  }

  if (checking) {
    return (
      <AuthShell title="تعيين كلمة مرور جديدة" subtitle="جارٍ التحقق من رابط الاستعادة">
        <p role="status" className="text-small text-[var(--color-text-secondary)]">
          جاري التحميل…
        </p>
      </AuthShell>
    );
  }

  if (done) {
    return (
      <AuthShell title="تم تحديث كلمة المرور" subtitle="جارِ تحويلك إلى لوحة التحكم…">
        <div className="flex justify-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-success-tint)]">
            <CheckCircle2 className="h-6 w-6 text-[var(--color-success)]" aria-hidden="true" />
          </span>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="تعيين كلمة مرور جديدة"
      subtitle="أدخل كلمة المرور الجديدة"
      footer={
        <Link href="/login" className="inline-flex min-h-11 items-center font-semibold text-[var(--color-accent)] hover:underline">
          العودة لتسجيل الدخول
        </Link>
      }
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
          <label className="label" htmlFor="password">كلمة المرور الجديدة</label>
          <div className="relative">
            <input
              id="password"
              name="new-password"
              className="input pe-12"
              type={showPass ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={MAX_PASSWORD_LENGTH}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              dir="ltr"
              aria-describedby="password-hint"
            />
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              aria-label={showPass ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
              aria-pressed={showPass}
              className="absolute end-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-hover)] hover:text-[var(--color-text)]"
            >
              {showPass ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
          <p id="password-hint" className="hint">{MIN_PASSWORD_LENGTH} أحرف على الأقل</p>
        </div>

        <div>
          <label className="label" htmlFor="confirm">تأكيد كلمة المرور</label>
          <input
            id="confirm"
            name="confirm-password"
            className="input"
            type={showPass ? 'text' : 'password'}
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            maxLength={MAX_PASSWORD_LENGTH}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            dir="ltr"
          />
        </div>

        <Button type="submit" size="lg" block disabled={loading || password.length < MIN_PASSWORD_LENGTH || password !== confirm}>
          {loading ? 'جاري الحفظ…' : 'حفظ كلمة المرور الجديدة'}
        </Button>
      </form>
    </AuthShell>
  );
}
