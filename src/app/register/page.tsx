import Link from 'next/link';
import { MessageCircle } from 'lucide-react';
import RegisterForm from './register-form';
import { AuthShell } from '@/components/ui/auth-shell';
import { SIGNUP_WHATSAPP_URL } from '@/lib/support';

/**
 * UX-02: self-serve signup is paused (SIGNUP_ENABLED=false since 2026-10-06, and it cannot be
 * switched on until the auth.users column defaults are fixed and Turnstile keys exist). The
 * landing used to send every visitor into a form that answered 503 — this gate replaces that
 * dead end with the channel that actually opens a store today. Flip the env flag and the real
 * form comes back; no code change.
 */
export default function RegisterPage() {
  // Fail CLOSED: only the literal `true` opens self-serve signup. Before this, any unset or
  // mistyped value ("True", "1", a trailing space) rendered the form while the API answered 503 —
  // the exact dead end UX-02 removed.
  if (process.env.SIGNUP_ENABLED === 'true') {
    return <RegisterForm />;
  }

  return (
    <AuthShell
      title="فتح المتاجر متوقف مؤقتًا"
      subtitle="نسجّل المتاجر يدويًا هالفترة"
      footer={
        <>
          لديك حساب؟{' '}
          <Link href="/login" className="inline-flex min-h-12 min-w-11 items-center justify-center font-semibold text-[var(--color-accent)] hover:underline">
            دخول
          </Link>
        </>
      }
    >
      <p className="text-small leading-7 text-[var(--color-text-secondary)]">
        ننشئ لك الحساب، ونرفع قائمتك، ونشغّل شاشة المطبخ ونقطة البيع معك. راسلنا على
        واتساب ونجهّزها في نفس اليوم.
      </p>
      <a
        href={SIGNUP_WHATSAPP_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="btn btn-primary btn-lg btn-block mt-4"
      >
        <MessageCircle className="h-4 w-4" aria-hidden="true" />
        اطلب فتح متجرك
      </a>
      <p className="mt-3 text-center text-caption leading-6 text-[var(--color-text-secondary)]">
        14 يوم تجربة مجانية كاملة — بلا بطاقة ائتمان.
      </p>
    </AuthShell>
  );
}
