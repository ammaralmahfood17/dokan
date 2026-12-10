'use client';

// The docket's print controls. Auto-print runs ONCE, after mount, and only when the
// URL says ?print=1 — a chef who re-opens the tab later gets the page, not a second
// copy of the paper, and a browser that blocks print() is silent rather than stuck.

import Link from 'next/link';
import { useEffect, useRef } from 'react';

export function DocketPrint({ auto }: { auto: boolean }) {
  const fired = useRef(false);

  useEffect(() => {
    if (!auto || fired.current) return;
    fired.current = true;
    // One frame after paint: Safari prints blank if print() lands before layout.
    const id = window.setTimeout(() => window.print(), 150);
    return () => window.clearTimeout(id);
  }, [auto]);

  return (
    <div className="no-print mt-4 flex gap-2">
      <button
        type="button"
        onClick={() => window.print()}
        className="min-h-10 flex-1 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-label font-bold text-[var(--color-on-primary)]"
      >
        طباعة
      </button>
      <Link
        href="/dashboard/kitchen"
        className="flex min-h-10 flex-1 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border-strong)] px-3 text-label font-bold"
      >
        إغلاق
      </Link>
    </div>
  );
}
