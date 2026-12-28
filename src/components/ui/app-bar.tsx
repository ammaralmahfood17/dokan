import { Menu } from 'lucide-react';

/**
 * AppBar — the owner shell's phone/tablet header (§3.4): 64px sticky, the ink
 * store mark + store name at the inline start, and a 44px menu button at the
 * inline end that opens the nav drawer.
 *
 * It is a real primitive (not inline markup) so the 64px height and the 44px
 * target stay identical on every screen that needs the shell header.
 */
export function AppBar({
  storeName,
  onMenuOpen,
  menuLabel = 'فتح القائمة',
  actions,
}: {
  storeName: string;
  onMenuOpen: () => void;
  menuLabel?: string;
  /** Optional slot before the menu button — the quick store open/close switch. */
  actions?: React.ReactNode;
}) {
  const initial = storeName.trim().slice(0, 1) || 'د';
  return (
    <header className="sticky top-0 z-[var(--z-sticky)] flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-surface)]/95 px-4 backdrop-blur-md lg:hidden print:hidden">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-ink)] text-small font-bold text-white"
        >
          {initial}
        </span>
        <span className="truncate text-label font-bold text-[var(--color-text)]">
          {storeName}
        </span>
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      <button
        type="button"
        onClick={onMenuOpen}
        aria-label={menuLabel}
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text)] transition-colors duration-[var(--motion-fast)] hover:bg-[var(--color-hover)]"
      >
        <Menu className="h-5 w-5" aria-hidden="true" />
      </button>
    </header>
  );
}
