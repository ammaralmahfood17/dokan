'use client';

// D7: Offline indicator — a slim banner instead of a full-screen block so
// the customer can still see the menu and their cart while offline.
// Listens to navigator.onLine events; disappears automatically on reconnect.
import { WifiOff } from 'lucide-react';
import { useOnline } from '@/components/ui/use-online';

export function OfflineBanner({
  placement = 'top',
  aboveNav = false,
}: {
  placement?: 'top' | 'bottom';
  /** Dashboard only: sit above the 56px phone bottom nav instead of under it. */
  aboveNav?: boolean;
} = {}) {
  const isOnline = useOnline();

  if (isOnline) return null;

  const isTop = placement === 'top';
  const bottomClass = aboveNav
    ? 'bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-0'
    : 'bottom-0 pb-safe-bottom';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-x-0 ${
        isTop ? 'top-0' : bottomClass
      } z-[var(--z-toast)] flex items-center justify-center gap-2 border-[var(--color-warn)]/25 bg-[var(--color-warn-tint)] px-4 py-2.5 text-caption font-semibold text-[var(--color-warn)] ${
        isTop ? 'border-b' : 'border-t'
      }`}
    >
      <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="text-center">
        أنت غير متصل — يمكنك متابعة التصفح وإرسال الطلب عند عودة الاتصال
      </span>
    </div>
  );
}
