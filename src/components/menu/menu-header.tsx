'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { History, Languages, ReceiptText, UserRound } from 'lucide-react';
import { langOfText } from '@/lib/i18n';
import { Sheet } from './sheet';
import { Num } from '@/components/ui/money';

/**
 * The public menu header (v2.0 §5): store name (wraps to two lines, never a
 * truncated slug), «طاولة 1», and a labelled language toggle. The waiter and
 * bill actions live in a «خدمة الطاولة» bottom sheet, not as tabs beside the
 * identity (N3).
 */
export function MenuHeader({
  projectName,
  tableNumber,
  showService,
  lang,
  showLangToggle,
  onToggleLang,
  busyAction,
  onCallService,
  hasOrders,
  onOpenOrders,
  pickup = false,
  orderingOpen = true,
  projectSlug,
  hasBill = false,
  onOpenBill,
}: {
  projectName: string;
  /** null on the pickup page. */
  tableNumber: number | null;
  showService: boolean;
  lang: 'ar' | 'en';
  showLangToggle: boolean;
  onToggleLang: () => void;
  busyAction: 'waiter' | 'bill' | null;
  onCallService: (kind: 'waiter' | 'bill') => void;
  /** Car pickup: the subtitle names the handover, not a table (critique 2027-01-02, F9). */
  pickup?: boolean;
  /**
   * False while the shop is closed or outside its hours. The service calls can only fail
   * then, so the sheet says so instead of offering two dead buttons (critique 2027-01-02, F2).
   */
  orderingOpen?: boolean;
  /** Used for the «تغيير» link next to the table number. */
  projectSlug?: string;
  /** The device has a guest id (it has placed at least one order). */
  hasOrders: boolean;
  onOpenOrders: () => void;
  /** The shop accepted this table's bill, so the guest can reopen it. */
  hasBill?: boolean;
  onOpenBill?: () => void;
}) {
  const [serviceOpen, setServiceOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  // The category strip is sticky under this header. Its offset used to be a
  // hard-coded 64px that broke when the store name wrapped to two lines — the
  // header now measures itself into a CSS variable the strip reads.
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const apply = () =>
      document.documentElement.style.setProperty('--menu-header-h', `${Math.round(el.getBoundingClientRect().height)}px`);
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <>
      <header ref={headerRef} className="sticky top-0 z-[var(--z-sticky)] border-b border-[var(--color-border)] bg-[var(--color-surface)]/95 backdrop-blur">
        <div className="menu-shell flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <h1
              lang={langOfText(projectName)}
              className="line-clamp-2 font-[family-name:var(--font-display)] text-h3 font-bold leading-[1.35] text-[var(--color-text)]"
            >
              {projectName}
            </h1>
            {/* The table is the most important fact on the order, so it is a chip with a way
                back to the picker — a mis-tap on the grid was uncorrectable (critique
                2027-01-02, F10). */}
            <p className="mt-0.5 flex items-center gap-2 text-caption text-[var(--color-text-secondary)]">
              {pickup || tableNumber === null ? (
                'اطلب للسيارة'
              ) : (
                <>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-surface-sunken)] px-2 py-0.5 font-bold text-[var(--color-text)]">
                    طاولة <Num>{tableNumber}</Num>
                  </span>
                  {projectSlug ? (
                    <Link
                      href={`/${projectSlug}`}
                      className="font-semibold text-[var(--color-accent)] underline-offset-2 hover:underline"
                    >
                      تغيير
                    </Link>
                  ) : null}
                </>
              )}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {showLangToggle && (
              <button
                type="button"
                onClick={onToggleLang}
                aria-label={
                  lang === 'ar' ? 'EN — التبديل إلى الإنجليزية' : 'عربي — Switch to Arabic'
                }
                aria-pressed={lang === 'en'}
                className="inline-flex h-12 items-center gap-1.5 rounded-[var(--radius-md)] px-2 text-small font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-hover)]"
              >
                <Languages className="h-4 w-4" aria-hidden="true" />
                {lang === 'ar' ? 'English' : 'عربي'}
              </button>
            )}
            {showService && (
              <button
                type="button"
                onClick={() => setServiceOpen(true)}
                className="inline-flex h-12 items-center rounded-[var(--radius-md)] border border-[var(--color-border-strong)] px-3 text-small font-semibold text-[var(--color-text)] hover:bg-[var(--color-hover)]"
              >
                النادل والفاتورة
              </button>
            )}
          </div>
        </div>
      </header>

      {serviceOpen && (
        <Sheet title="النادل والفاتورة" onClose={() => setServiceOpen(false)}>
          <div className="space-y-2 pb-2">
            {!orderingOpen && (
              <p
                role="status"
                className="mb-1 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-sunken)] px-3 py-2 text-caption font-semibold text-[var(--color-text-secondary)]"
              >
                المتجر مسكّر الحين — تقدر تطلب من الكاشير مباشرة.
              </p>
            )}
            <button
              type="button"
              disabled={busyAction !== null || !orderingOpen}
              onClick={() => {
                onCallService('waiter');
                setServiceOpen(false);
              }}
              className="btn btn-secondary btn-lg w-full justify-start disabled:opacity-50"
            >
              <UserRound className="h-5 w-5" aria-hidden="true" />
              استدعاء موظف
            </button>
            <button
              type="button"
              disabled={busyAction !== null || !orderingOpen}
              onClick={() => {
                onCallService('bill');
                setServiceOpen(false);
              }}
              className="btn btn-secondary btn-lg w-full justify-start disabled:opacity-50"
            >
              <ReceiptText className="h-5 w-5" aria-hidden="true" />
              طلب الفاتورة
            </button>
            {hasOrders && (
              <button
                type="button"
                onClick={() => {
                  setServiceOpen(false);
                  onOpenOrders();
                }}
                className="btn btn-secondary btn-lg w-full justify-start"
              >
                <History className="h-5 w-5" aria-hidden="true" />
                طلباتي
              </button>
            )}
            {hasBill && onOpenBill && (
              <button
                type="button"
                onClick={() => {
                  setServiceOpen(false);
                  onOpenBill();
                }}
                className="btn btn-secondary btn-lg w-full justify-start"
              >
                <ReceiptText className="h-5 w-5" aria-hidden="true" />
                فاتورتي
              </button>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}
