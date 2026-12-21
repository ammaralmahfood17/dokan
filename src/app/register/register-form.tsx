'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useCallback, useState } from 'react';
import { AuthShell } from '@/components/ui/auth-shell';
import { Button } from '@/components/ui/button';
import { TurnstileWidget } from '@/components/turnstile-widget';
import { ResendConfirmationButton } from '@/components/resend-confirmation-button';
// The signup API is the real boundary (src/lib/password-policy.ts); reading the constant here
// instead of repeating "10" is what keeps the client hint from drifting away from it.
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '@/lib/password-policy';
import { Eye, EyeOff } from 'lucide-react';

export default function RegisterForm() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // FIX-S-007: إظهار/إخفاء كلمة المرور
  const [showPass, setShowPass] = useState(false);
  // Owner decisions 7 + 8: confirmations are ON, so a successful signup means "go confirm
  // your email", not "you are logged in".
  const [sent, setSent] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [touched, setTouched] = useState<{ email?: boolean; password?: boolean }>({});

  const handleTurnstileExpire = useCallback(() => setTurnstileToken(''), []);

  const emailErr = touched.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? 'الإيميل غير صحيح' : null;
  // UX only — the authoritative check is the signup API (src/lib/password-policy.ts, whose
  // MIN_PASSWORD_LENGTH is 10). Keep this in step with it: a drifted client rule is a
  // confusing error, never a security hole.
  const passErr =
    touched.password && password.length < MIN_PASSWORD_LENGTH
      ? `كلمة المرور أقل من ${MIN_PASSWORD_LENGTH} أحرف`
      : null;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const apiRes = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          fullName: fullName.trim(),
          turnstileToken,
        }),
      });

      const apiJson = await apiRes.json();

      if (!apiRes.ok) {
        // The API already answers in Arabic — show its sentence, never the raw JSON blob.
        setError(apiJson?.error || 'فشل إنشاء الحساب');
        setLoading(false);
        return;
      }

      // Owner decision 7: with confirmations ON there is no session to create here — the
      // merchant confirms by email first. Pushing to /onboarding would bounce them straight
      // back to /login, which is exactly the confusing dead end this replaces.
      setLoading(false);
      setSent(true);
    } catch {
      setError('حدث خطأ غير متوقع أثناء إنشاء الحساب.');
      setLoading(false);
    }
  }

  if (sent) {
    return (
      <AuthShell
        title="تأكيد البريد الإلكتروني"
        subtitle="خطوة أخيرة قبل إعداد متجرك"
      >
        <p className="text-small leading-7 text-[var(--color-text-secondary)]">
          أرسلنا رابط تأكيد إلى{' '}
          <span dir="ltr" className="font-semibold text-[var(--color-text)]">
            {email.trim()}
          </span>
          . افتح الرابط لتأكيد حسابك، بعدها سجّل الدخول وابدأ بإعداد متجرك.
        </p>
        <Button size="lg" block className="mt-4" onClick={() => router.push('/login')}>
          تسجيل الدخول
        </Button>
        {/* Until SMTP is wired up (owner decision 3) the mail may simply never arrive; the
            super-admin panel can confirm the account by hand. */}
        <ResendConfirmationButton email={email.trim()} className="mt-3" />
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="إنشاء حساب"
      subtitle="ابدأ متجرك في دقائق"
      footer={
        <>
          لديك حساب؟{' '}
          <Link href="/login" className="inline-flex min-h-12 min-w-11 items-center justify-center font-semibold text-[var(--color-accent)] hover:underline">
            دخول
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label className="label" htmlFor="fullName">
            الاسم
          </label>
          <input
            id="fullName"
            name="fullName"
            className="input"
            required
            maxLength={80}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
        </div>

        <div>
          <label className="label" htmlFor="email">
            البريد الإلكتروني
          </label>
          <input
            id="email"
            name="email"
            className={`input ${emailErr ? 'input-error' : ''}`}
            type="email"
            inputMode="email"
            autoComplete="email"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, email: true }))}
            dir="ltr"
            aria-invalid={!!emailErr}
            aria-describedby={emailErr ? 'email-error' : undefined}
          />
          {emailErr && (
            <p id="email-error" className="error-text" role="alert">
              {emailErr}
            </p>
          )}
        </div>

        <div>
          <label className="label" htmlFor="password">
            كلمة المرور
          </label>
          <div className="relative">
            <input
              id="password"
              name="password"
              className={`input pe-12 ${passErr ? 'input-error' : ''}`}
              type={showPass ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={MAX_PASSWORD_LENGTH}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, password: true }))}
              dir="ltr"
              aria-invalid={!!passErr}
              aria-describedby={passErr ? 'password-error' : 'password-hint'}
            />
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              aria-label={showPass ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
              aria-pressed={showPass}
              className="absolute end-1 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-hover)] hover:text-[var(--color-text)]"
            >
              {showPass ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
          {passErr && (
            <p id="password-error" className="error-text" role="alert">
              {passErr}
            </p>
          )}
          {!passErr && (
            <p id="password-hint" className="hint">
              {MIN_PASSWORD_LENGTH} أحرف على الأقل
            </p>
          )}
        </div>

        {/* Renders only when NEXT_PUBLIC_TURNSTILE_SITE_KEY is set; the server makes the
            same decision on its own (src/lib/turnstile.ts). */}
        <TurnstileWidget onToken={setTurnstileToken} onExpire={handleTurnstileExpire} />

        {error && (
          <p
            role="alert"
            className="rounded-[var(--radius-md)] border border-[var(--color-danger)]/20 bg-[var(--color-danger-tint)] px-3 py-2 text-small text-[var(--color-danger)]"
          >
            {error}
          </p>
        )}

        <Button type="submit" size="lg" block disabled={loading || !!emailErr || !!passErr}>
          {loading ? 'جاري الإنشاء…' : 'إنشاء الحساب'}
        </Button>
      </form>
    </AuthShell>
  );
}
