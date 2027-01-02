'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Package,
  Boxes,
  ClipboardList,
  HandCoins,
  ChefHat,
  Gift,
  Monitor,
  QrCode,
  BarChart3,
  Settings,
  LogOut,
  X,
  ChevronsUpDown,
  MessageCircle,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useNavPrefetch } from '@/lib/use-nav-prefetch';
import { AppBar } from '@/components/ui/app-bar';
import { StoreOrderingToggle } from '@/components/dashboard/store-ordering-toggle';
import { toast } from 'sonner';
import type { StaffRole } from '@/lib/types';
import { SUPPORT_WHATSAPP_URL } from '@/lib/support';

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles?: readonly StaffRole[];
};

type NavGroup = { title?: string; items: NavItem[] };

/**
 * Owner shell nav (§5 «Owner shell»). Two groups keep the six operational
 * destinations apart from the three the owner visits weekly; role filtering is
 * unchanged from the previous shell.
 */
const NAV_GROUPS: NavGroup[] = [
  {
    title: 'اليومية',
    items: [
      { href: '/dashboard', label: 'الرئيسية', icon: LayoutDashboard },
      { href: '/dashboard/orders', label: 'الطلبات', icon: ClipboardList },
      { href: '/dashboard/unpaid', label: 'المستحقات', icon: HandCoins },
      // F1 (audit 2026-11-30): the page itself already allows staff (tables/page.tsx:10) — only the
      // QR/table management controls behind it are owner/manager. Hiding the whole tab cut waiters
      // off from the session bill on their own phone, which is the screen they need most.
      { href: '/dashboard/tables', label: 'الطاولات و QR', icon: QrCode },
    ],
  },
  {
    title: 'التحضير والبيع',
    items: [
      { href: '/dashboard/products', label: 'المنتجات', icon: Package, roles: ['owner', 'manager'] },
      { href: '/dashboard/pos', label: 'نقطة البيع', icon: Monitor },
      { href: '/dashboard/kitchen', label: 'شاشة المطبخ', icon: ChefHat },
    ],
  },
  {
    title: 'الإدارة',
    items: [
      { href: '/dashboard/inventory', label: 'المخزون', icon: Boxes, roles: ['owner', 'manager'] },
      // Phase 6: any signed-in staff can stamp a card at the counter.
      { href: '/dashboard/loyalty', label: 'الولاء', icon: Gift },
      { href: '/dashboard/analytics', label: 'الإحصائيات', icon: BarChart3, roles: ['owner', 'manager'] },
      { href: '/dashboard/settings', label: 'الإعدادات', icon: Settings, roles: ['owner'] },
    ],
  },
];

/**
 * Bottom nav (below 1024): the four operational screens an owner flips between
 * all shift — home, POS, kitchen, tables. Deliberately not derived from
 * NAV_GROUPS; the rest of the nav lives in the app bar's drawer (header menu).
 */
const NAV_BAR: NavItem[] = [
  { href: '/dashboard', label: 'الرئيسية', icon: LayoutDashboard },
  { href: '/dashboard/pos', label: 'نقطة البيع', icon: Monitor },
  { href: '/dashboard/kitchen', label: 'شاشة المطبخ', icon: ChefHat },
  // F1 (audit 2026-11-30): the page itself already allows staff (tables/page.tsx:10) — only the
  // QR/table management controls behind it are owner/manager. Hiding the whole tab cut waiters
  // off from the session bill on their own phone, which is the screen they need most.
  { href: '/dashboard/tables', label: 'الطاولات و QR', icon: QrCode },
  { href: '/dashboard/products', label: 'المنتجات', icon: Package, roles: ['owner', 'manager'] },
];

const ROLE_LABEL: Record<StaffRole, string> = {
  owner: 'مالك',
  manager: 'مدير',
  staff: 'موظف',
};

export function AppSidebar({
  projectName,
  role,
  projectId,
  isAcceptingOrders,
  children,
}: {
  projectName: string;
  role: StaffRole;
  projectId: string;
  isAcceptingOrders: boolean;
  /** The page content. The shell owns the content column so the app bar and the
   *  bottom nav stay in one place for every dashboard route. */
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);

  // The drawer declared aria-modal but trapped nothing: Tab walked into the page behind it
  // and Escape only worked if focus happened to be on the (unfocusable) backdrop
  // (critique 2027-01-02, F19). Trap Tab, close on Escape from anywhere, restore focus.
  useEffect(() => {
    if (!isOpen) return;
    const opener = document.activeElement as HTMLElement | null;
    const panel = drawerRef.current;
    panel?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        return;
      }
      if (e.key !== 'Tab' || !panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'
        )
      ).filter((node) => node.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      opener?.focus?.();
    };
  }, [isOpen]);
  const [storeMenuOpen, setStoreMenuOpen] = useState(false);
  // Prefetch is a desktop affordance: on a phone/tablet it spends the waiter's
  // data on routes they may never open.
  const canPrefetch = useNavPrefetch();
  // Close the drawer on navigation. Reset state during RENDER (not in an
  // effect) so a route change that re-renders this shell also folds the drawer
  // without a cascading second render.
  const [prevPath, setPrevPath] = useState(pathname);
  if (prevPath !== pathname) {
    setPrevPath(pathname);
    setIsOpen(false);
    setStoreMenuOpen(false);
  }

  useEffect(() => {
    if (!canPrefetch) return;
    if (role === 'owner') {
      try { router.prefetch('/dashboard/settings'); } catch {}
    }
    if (role !== 'staff') {
      try { router.prefetch('/dashboard/tables'); } catch {}
      try { router.prefetch('/dashboard/analytics'); } catch {}
    }
  }, [role, router, canPrefetch]);

  async function logout() {
    try {
      const { createClient, isBrowserSupportMode } = await import('@/lib/supabase/client');

      if (isBrowserSupportMode()) {
        const response = await fetch('/api/super-admin/impersonate/end', { method: 'POST' });
        if (response.status === 401) {
          // Marker already dead — the API cleared the support cookies. Leave support mode.
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- support mode needs a full reload: SPA navigation keeps the old Supabase browser client
          window.location.assign('/login');
          return;
        }
        const result = await response.json();
        if (!response.ok || !result.ok) throw new Error('support session end failed');
        window.location.assign(
          result.restored ? '/super-admin/subscriptions' : '/login'
        );
        return;
      }

      const supabase = createClient();
      await supabase.auth.signOut();
      // Purge SW-cached pages/RSC so the next user of this device never gets
      // the previous session's data served from cache (iOS PWA has no
      // user-scoped storage isolation).
      const { purgeServiceWorkerState } = await import('@/lib/sw-purge');
      await purgeServiceWorkerState();
      // One-way: logout must not leave the protected page on the back stack.
      router.replace('/login');
      router.refresh();
    } catch {
      toast.error('تعذّر تسجيل الخروج — حاول مرة أخرى');
    }
  }

  function isActive(href: string) {
    if (href === '/dashboard') return pathname === '/dashboard';
    return pathname.startsWith(href);
  }

  function allowed(item: NavItem) {
    return !item.roles || item.roles.includes(role);
  }

  /** One nav row — desktop sidebar and mobile drawer share the markup. */
  function navRow(item: NavItem, onNavigate?: () => void) {
    const active = isActive(item.href);
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        href={item.href}
        prefetch={canPrefetch}
        onClick={onNavigate}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'flex min-h-12 items-center gap-3 rounded-[var(--radius-md)] px-3 text-label font-semibold transition-colors duration-[var(--motion-fast)]',
          active
            ? 'bg-[var(--color-primary-tint)] text-[var(--color-primary)]'
            : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)]'
        )}
      >
        <Icon
          aria-hidden="true"
          className={cn('h-[18px] w-[18px] shrink-0', active ? 'text-[var(--color-primary)]' : 'text-[var(--color-text-secondary)]')}
        />
        <span className="truncate">{item.label}</span>
      </Link>
    );
  }

  function navList(onNavigate?: () => void) {
    return (
      <nav aria-label="التنقل الرئيسي" className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
        {NAV_GROUPS.map((group, index) => {
          const items = group.items.filter(allowed);
          if (!items.length) return null;
          return (
            <div key={group.title ?? `group-${index}`} className="flex flex-col gap-0.5">
              {group.title && (
                <p className="px-3 pb-1 text-caption font-semibold text-[var(--color-text-secondary)]">
                  {group.title}
                </p>
              )}
              {items.map((item) => (
                <div key={item.href}>{navRow(item, onNavigate)}</div>
              ))}
            </div>
          );
        })}
      </nav>
    );
  }

  const initial = projectName.trim().slice(0, 1).toUpperCase() || '—';

  return (
    <>
      {/* Desktop sidebar — 240px at the inline START (right in RTL). Sits above
          the page scroll so a long product list never scrolls the nav away. */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-e border-[var(--color-border)] bg-[var(--color-surface)] lg:flex print:hidden">
        <div className="flex h-16 shrink-0 items-center gap-2.5 px-5">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-surface-sunken)] text-small font-bold text-[var(--color-text)]"
          >
            {initial}
          </span>
          <span className="truncate font-display text-h3 font-bold text-[var(--color-text)]">
            {projectName}
          </span>
        </div>

        {navList()}

        {/* One tap to stop/start taking orders — the shop closes at rush time, not
            from a settings form. Lives above the store switcher so it is visible on
            every screen without opening anything. */}
        {role === 'owner' ? (
          <div className="border-t border-[var(--color-border)] px-3 py-2.5">
            <StoreOrderingToggle
              key={String(isAcceptingOrders)}
              projectId={projectId}
              initialAccepting={isAcceptingOrders}
              className="justify-between"
            />
          </div>
        ) : null}

        {/* Store switcher at the bottom. The sign-out path lives here (and in the
            drawer) — same logout() as before, no duplicate auth logic. */}
        <div className="relative shrink-0 border-t border-[var(--color-border)] p-3">
          {storeMenuOpen && (
            <>
              <div
                role="presentation"
                className="fixed inset-0 z-[var(--z-dropdown)]"
                onClick={() => setStoreMenuOpen(false)}
              />
              <div
                id="store-switcher-menu"
                className="absolute inset-inline-3 bottom-[calc(100%-0.25rem)] z-[var(--z-drawer)] overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-1 shadow-float"
              >
                {role === 'owner' && (
                  <Link
                    href="/dashboard/settings"
                    className="flex min-h-12 items-center gap-2.5 rounded-[var(--radius-sm)] px-3 text-label font-semibold text-[var(--color-text)] hover:bg-[var(--color-hover)]"
                  >
                    <Settings className="h-4 w-4 text-[var(--color-text-secondary)]" aria-hidden="true" />
                    إعدادات المتجر
                  </Link>
                )}
                {/* The dashboard had no support entry at all — a merchant hitting an
                    error had nowhere to go (critique 2027-01-02, F20). */}
                <a
                  href={SUPPORT_WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-12 items-center gap-2.5 rounded-[var(--radius-sm)] px-3 text-label font-semibold text-[var(--color-text)] hover:bg-[var(--color-hover)]"
                >
                  <MessageCircle className="h-4 w-4 text-[var(--color-text-secondary)]" aria-hidden="true" />
                  المساعدة والدعم
                </a>
                <button
                  type="button"
                  onClick={logout}
                  className="flex min-h-12 w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-3 text-start text-label font-semibold text-[var(--color-text)] hover:bg-[var(--color-danger-tint)] hover:text-[var(--color-danger)]"
                >
                  <LogOut className="h-4 w-4 text-[var(--color-text-secondary)]" aria-hidden="true" />
                  تسجيل الخروج
                </button>
              </div>
            </>
          )}
          <button
            type="button"
            aria-expanded={storeMenuOpen}
            aria-controls="store-switcher-menu"
            onClick={() => setStoreMenuOpen((open) => !open)}
            className="flex w-full items-center gap-2.5 rounded-[var(--radius-md)] p-1.5 text-start transition-colors duration-[var(--motion-fast)] hover:bg-[var(--color-hover)]"
          >
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-primary-tint)] text-small font-bold text-[var(--color-text)]"
            >
              {initial}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-label font-semibold text-[var(--color-text)]">
                {projectName}
              </span>
              <span className="block text-caption text-[var(--color-text-secondary)]">
                {ROLE_LABEL[role]}
              </span>
            </span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 text-[var(--color-text-secondary)]" aria-hidden="true" />
          </button>
        </div>
      </aside>

      {/* Content column — shared by both breakpoints. */}
      <div className="flex min-w-0 flex-1 flex-col">
        <AppBar
          storeName={projectName}
          onMenuOpen={() => setIsOpen(true)}
          actions={
            role === 'owner' ? (
              <StoreOrderingToggle
                key={String(isAcceptingOrders)}
                projectId={projectId}
                initialAccepting={isAcceptingOrders}
                compact
              />
            ) : null
          }
        />

        <main className="mx-auto w-full max-w-[1200px] flex-1 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] lg:pb-0">
          {children}
        </main>
      </div>

      {/* Drawer — phones and tablets (<1024). Holds every destination the bottom
          nav cannot fit; the z-index stays below Modal/Sheet (300 < 500). */}
      {isOpen && (
        <div className="lg:hidden">
          <div
            role="presentation"
            className="fixed inset-0 z-[var(--z-drawer)] bg-black/40 animate-fade-in"
            onClick={() => setIsOpen(false)}
          />
          <div
            ref={drawerRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="قائمة التنقل"
            className="fixed inset-y-0 start-0 z-[var(--z-drawer)] flex w-[280px] max-w-[85vw] flex-col border-e border-[var(--color-border)] bg-[var(--color-surface)] shadow-float"
          >
            <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-[var(--color-border)] px-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-surface-sunken)] text-small font-bold text-[var(--color-text)]"
                >
                  {initial}
                </span>
                <span className="min-w-0">
                  <span className="block text-caption text-[var(--color-text-secondary)]">دكان</span>
                  <span className="block truncate text-label font-bold text-[var(--color-text)]">
                    {projectName}
                  </span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="إغلاق القائمة"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text-secondary)] hover:bg-[var(--color-hover)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {navList(() => setIsOpen(false))}

            <div className="shrink-0 border-t border-[var(--color-border)] p-3">
              <a
                href={SUPPORT_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-12 w-full items-center gap-3 rounded-[var(--radius-md)] px-3 text-start text-label font-semibold text-[var(--color-text-secondary)] transition-colors duration-[var(--motion-fast)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)]"
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                المساعدة والدعم
              </a>
              <button
                type="button"
                onClick={logout}
                className="flex min-h-12 w-full items-center gap-3 rounded-[var(--radius-md)] px-3 text-start text-label font-semibold text-[var(--color-text-secondary)] transition-colors duration-[var(--motion-fast)] hover:bg-[var(--color-danger-tint)] hover:text-[var(--color-danger)]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                تسجيل الخروج
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom nav — below 1024. Four destinations; the rest open from the
          app bar's drawer. */}
      <nav
        aria-label="التنقل السريع"
        className="fixed inset-x-0 bottom-0 z-[var(--z-sticky)] border-t border-[var(--color-border)] bg-[var(--color-surface)]/95 pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-md lg:hidden print:hidden"
      >
        <ul className="flex h-16 items-stretch">
          {NAV_BAR.filter(allowed).map((item) => {
            const active = isActive(item.href);
            const Icon = item.icon;
            return (
              <li key={item.href} className="flex-1">
                <Link
                  href={item.href}
                  prefetch={canPrefetch}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-16 w-full flex-col items-center justify-center gap-1 text-caption font-semibold transition-colors duration-[var(--motion-fast)]',
                    active
                      ? 'text-[var(--color-text)]'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text)]'
                  )}
                >
                  <Icon className="h-[22px] w-[22px]" aria-hidden="true" />
                  {/* One label, five equal cells at 360px: without truncate «الطاولات و QR»
                      wrapped to two lines inside a 64px bar (critique 2027-01-02, F21). */}
                  <span className="max-w-full truncate px-0.5">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}

