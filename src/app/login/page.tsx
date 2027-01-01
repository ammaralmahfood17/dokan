'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useState } from 'react';
// NOT a static import: @supabase/supabase-js was ~80KB of the 246KB this page shipped
// before first paint, for a client that is only needed when the form is SUBMITTED.
// Deferred to the submit handler, the SDK is fetched during the seconds a human takes
// to type. Measured: scripts/check-route-budgets.mjs.
import { classifyAuthError } from '@/lib/auth-errors';
import { safeNextPath } from '@/lib/safe-redirect';
import { ResendConfirmationButton } from '@/components/resend-confirmation-button';
import { AuthShell } from '@/components/ui/auth-shell';
import { SIGNUP_WHATSAPP_URL } from '@/lib/support';
import { Button } from '@/components/ui/button';
import { Eye, EyeOff } from 'lucide-react';

async function loadClient() {
  const { createClient } = await import('@/lib/supabase/client');
  return createClient();
}

function RegisteredNotice() {
  const searchParams = useSearchParams();
  if (searchParams.get('registered') !== '1') return null;
  return (
    <p
      role="status"
      className="mb-4 rounded-[var(--radius-md)] bg-[var(--color-success-tint)] px-3 py-2 text-center text-small font-semibold text-[var(--color-success)]"
    >
      تم إنشاء الحساب. يمكنك تسجيل الدخول الآن.
    </p>
  );
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Sanitised: `?next=` is attacker-controlled (see src/lib/safe-redirect.ts).
  const nextParam = safeNextPath(searchParams.get('next'));

  const [showPass, setShowPass] = useState(false); // FIX-S-007
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Only ONE error kind is actionable (amendment A5): an unconfirmed account.
  const [canResend, setCanResend] = useState(false);
  const [loading, setLoading] = useState(false);
  const [touched, setTouched] = useState<{ email?: boolean; password?: boolean }>({});

  const emailErr = touched.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? 'الإيميل غير صحيح' : null;
  // Deliberately 6, NOT the signup floor of 10 (audit T2 #2): accounts created before the
  // floor existed still have shorter passwords and must be able to sign in. Raising this
  // would lock real merchants out of their own store.
  const passErr = touched.password && password.length < 6 ? 'كلمة المرور أقل من 6 أحرف' : null;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCanResend(false);
    setLoading(true);

    // The SDK is a dynamic import here (see the note at the top of the file), so it can fail
    // on a flaky network or a blocked chunk — and before this try/catch that left the button
    // disabled with no message and an unhandled rejection. Auth errors are handled below;
    // this only covers "the code never ran".
    let supabase: Awaited<ReturnType<typeof loadClient>>;
    try {
      supabase = await loadClient();
    } catch {
      setLoading(false);
      setError('ما قدرنا نحمّل صفحة الدخول — تأكد من الاتصال وجرّب مرة ثانية.');
      return;
    }
    const { data, error: authError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (authError || !data.user) {
      setLoading(false);
      // Amendment A5 (decision 3): confirmations are ON, so "this account is not confirmed
      // yet" is a NORMAL state that used to be reported as a wrong password — sending the
      // merchant to hunt for a password they typed correctly.
      const classified = classifyAuthError(authError);
      setError(classified.message);
      setCanResend(classified.canResend);
      return;
    }

    // Route by account type:
    //   super admin → /super-admin/subscriptions
    //   store owner/staff → /dashboard
    //   no store yet → /onboarding
    // Super admin takes priority over nextParam (a logged-in super admin
    // never needs the guest redirect chain).
    const { data: isSuperAdmin, error: roleErr } = await supabase.rpc('is_super_admin');
    if (roleErr) {
      setLoading(false);
      setError('ما قدرنا نتأكد من نوع حسابك — تأكد من الاتصال وجرّب مرة ثانية.');
      return;
    }
    let dest = isSuperAdmin
      ? '/super-admin/subscriptions'
      : nextParam || '/dashboard';
    if (!isSuperAdmin && !nextParam) {
      const { data: membership, error: membershipErr } = await supabase
        .from('staff_members')
        .select('id')
        .eq('user_id', data.user.id)
        .limit(1)
        .maybeSingle();
      if (membershipErr) {
        setLoading(false);
        setError('تعذّر تحميل لوحة التحكم. تحقّق من الاتصال وحاول مرة أخرى.');
        return;
      }
      dest = membership ? '/dashboard' : '/onboarding';
    }

    setLoading(false);
    router.push(dest);
    router.refresh();
  }

  const blur = (field: 'email' | 'password') => () => setTouched((t) => ({ ...t, [field]: true }));

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <label className="label" htmlFor="email">البريد الإلكتروني</label>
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
          onBlur={blur('email')}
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
        <label className="label" htmlFor="password">كلمة المرور</label>
        <div className="relative">
          <input
            id="password"
            name="password"
            className={`input pe-12 ${passErr ? 'input-error' : ''}`}
            type={showPass ? 'text' : 'password'}
            autoComplete="current-password"
            required
            minLength={6}
            maxLength={72}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onBlur={blur('password')}
            dir="ltr"
            aria-invalid={!!passErr}
            aria-describedby={passErr ? 'password-error' : undefined}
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
      </div>

      <div className="flex justify-end">
        <Link
          href="/reset-password"
          className="inline-flex min-h-12 items-center text-small font-semibold text-[var(--color-accent)] hover:underline"
        >
          نسيت كلمة المرور؟
        </Link>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-[var(--radius-md)] border border-[var(--color-danger)]/20 bg-[var(--color-danger-tint)] px-3 py-2 text-small text-[var(--color-danger)]"
        >
          {error}
        </p>
      )}
      {canResend && email.trim() !== '' && (
        <ResendConfirmationButton email={email.trim()} className="text-center" />
      )}

      <Button type="submit" size="lg" block disabled={loading || !!emailErr || !!passErr}>
        {loading ? 'جاري الدخول…' : 'دخول'}
      </Button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <AuthShell
      title="تسجيل الدخول"
      subtitle="أدخل بياناتك للوصول إلى لوحة متجرك"
      footer={
        <>
          ليس لديك حساب؟{' '}
          {/* 2026-12-31: self-serve signup is closed (SIGNUP_ENABLED=false); a link
              that promised «إنشاء حساب» led to the «متوقف مؤقتًا» page. */}
          <a
            href={SIGNUP_WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-12 items-center font-semibold text-[var(--color-accent)] hover:underline"
          >
            اطلب فتح متجرك
          </a>
        </>
      }
    >
      <Suspense
        fallback={
          <p role="status" className="text-small text-[var(--color-text-secondary)]">
            جاري التحميل…
          </p>
        }
      >
        <RegisteredNotice />
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}
