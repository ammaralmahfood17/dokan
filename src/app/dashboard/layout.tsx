import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { getCurrentProject } from '@/lib/project';
import { AppSidebar } from '@/components/dashboard/app-sidebar';
import { ServiceRequestsLayer } from '@/components/dashboard/service-requests-layer';
import { ImpersonationBanner } from '@/components/impersonation-banner';
import { OfflineBanner } from '@/components/ui/offline-banner';
import { getImpersonationById } from '@/lib/super-admin';
import { Toaster } from 'sonner';
import { RENEW_WHATSAPP_URL } from '@/lib/support';

/** F-18: rendered per request so the proxy's CSP nonce reaches this page. */
export const dynamic = 'force-dynamic';

// The installable app is the MERCHANT's: the manifest is linked from the
// dashboard only. Customer menu pages carry no manifest — a guest orders in
// seconds and should never be asked to install anything.
export const metadata = { manifest: '/manifest.webmanifest' };

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Check support mode before touching tenant data. Once the short-lived JWT
  // expires, authenticated queries fail; the admin still needs this recovery
  // screen to restore their original session.
  const cookieStore = await cookies();
  const impSessionId = cookieStore.get('dokan-impersonation')?.value ?? '';
  let impersonation: { targetEmail: string; expiresAt: string; expired: boolean } | null = null;
  if (impSessionId) {
    const supportSession = await getImpersonationById(impSessionId);
    if (supportSession) {
      impersonation = {
        targetEmail: supportSession.targetEmail,
        expiresAt: supportSession.expiresAt,
        expired: supportSession.expired,
      };
    } else {
      impersonation = { targetEmail: '', expiresAt: '', expired: true };
    }
  }

  if (impersonation?.expired) {
    return (
      <div className="min-h-dvh bg-[var(--color-bg)]">
        <ImpersonationBanner targetEmail="" expiresAt="" expired />
      </div>
    );
  }

  const ctx = await getCurrentProject();

  if (!ctx) {
    redirect('/onboarding');
  }

  // Subscription warning banner (7-day grace). Runs server-side so it shows
  // for every staff member without extra data fetching. Null expiry = perpetual.
  let expiryWarn = '';
  const daysLeft = ctx.subscriptionDaysLeft;
  if (daysLeft !== null && daysLeft <= 7) {
    expiryWarn =
      daysLeft <= 0
        ? 'انتهى الاشتراك — تواصل مع إدارة دكان للتجديد.'
        : `ينتهي الاشتراك خلال ${daysLeft} ${daysLeft === 1 ? 'يوم واحد' : 'أيام'} — جدّد قبل انقطاع الخدمة.`;
  }

  return (
    /* Column first: the support banner is a SIBLING of the sidebar+content row, never a
       flex child of it. As a row child it stretched to the full document height and
       painted the whole dashboard red (measured 1466px tall on a 1466px page). */
    <div className="flex min-h-dvh flex-col bg-[var(--color-bg)]">
      {/* Phase C: persistent support-mode banner (top of every dashboard page) */}
      {impersonation && (
        <ImpersonationBanner
          targetEmail={impersonation.targetEmail}
          expiresAt={impersonation.expiresAt}
          expired={impersonation.expired}
        />
      )}

      {expiryWarn && (
        <div role="status" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-[var(--color-danger)]/20 bg-[var(--color-danger-tint)] px-4 py-2.5 text-center text-caption font-semibold text-[var(--color-danger)]">
          <span>{expiryWarn}</span>
          {/* The banner said «جدّد» and offered nothing to press (critique 2027-01-02, F20). */}
          <a
            href={RENEW_WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-9 items-center rounded-[var(--radius-sm)] border border-[var(--color-danger)] px-3 py-1 font-bold text-[var(--color-danger)] underline-offset-2 hover:underline"
          >
            جدّد عبر واتساب
          </a>
        </div>
      )}

      {/* Owner shell — sidebar at ≥1024, app bar + bottom nav + drawer below.
          It owns the content column so page headers and the shell agree. */}
      <div className="flex min-h-0 flex-1">
        <AppSidebar
          projectName={ctx.project.name}
          role={ctx.membership.role}
          projectId={ctx.project.id}
          isAcceptingOrders={ctx.project.is_accepting_orders !== false}
        >
          {/* Shell-level «طلب موظف / طلب فاتورة» feed: the request reaches staff on
              whatever screen they are on (the kitchen board keeps its own). */}
          <ServiceRequestsLayer projectId={ctx.project.id} />
          {children}
        </AppSidebar>
      </div>

      {/* Merchant-side connection state: the kitchen claimed «متصل مباشر»
          with no connection check until the 2026-10-22 audit, and this banner
          existed only on the customer menu. Bottom placement so it cannot
          cover the support-mode bar. */}
      <OfflineBanner placement="bottom" aboveNav />

      {/* Sonner lives here, not in the root layout: the five dashboard screens
          that toast are all under /dashboard, and the public menu now uses its own
          ~1KB MenuToaster. actionButtonStyle keeps sonner's action button at the
          44px touch contract. */}
      <Toaster
        position="top-center"
        offset={84}
        mobileOffset={84}
        richColors
        dir="rtl"
        style={{ fontFamily: 'var(--font-sans)' }}
        toastOptions={{
          actionButtonStyle: { minHeight: '44px' },
          classNames: { toast: 'font-sans' },
        }}
      />
    </div>
  );
}
