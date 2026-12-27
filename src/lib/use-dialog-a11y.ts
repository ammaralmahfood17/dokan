'use client';

import { useEffect, useRef, type RefObject } from 'react';

/**
 * Escape + focus trap for a hand-rolled dialog (audit 2026-12-27 §13).
 *
 * The POS sheets are not built on <Modal>, so they had neither: `onKeyDown` on the container
 * only fires when focus is already inside it — and after a tap on a button that unmounts, or
 * on first open when nothing is focused yet, Escape did nothing at all. A keyboard user was
 * stuck in the sheet, and Tab walked straight out into the page behind it.
 *
 * Same rules as Modal: one document-level listener, Tab cycles inside, Shift+Tab wraps, and
 * focus returns to whatever opened the dialog when it unmounts.
 */
export function useDialogA11y(
  ref: RefObject<HTMLElement | null>,
  onClose: () => void,
  enabled = true
) {
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!enabled) return;
    const opener = document.activeElement as HTMLElement | null;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const el = ref.current;
      if (!el) return;
      const nodes = el.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      const outside = !el.contains(active);
      if (e.shiftKey && (active === first || outside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || outside)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, [ref, enabled]);
}
