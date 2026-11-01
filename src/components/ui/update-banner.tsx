'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

/**
 * UpdateBanner — bottom anchored so it can never cover the store header, and
 * offset above the cart bar through --dk-bottom-offset.
 */
export function UpdateBanner({
  onUpdate,
  onDismiss,
}: {
  onUpdate: () => void;
  onDismiss: () => void;
}) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => {
      setVisible(false);
      onDismiss();
    }, 6000);
    return () => clearTimeout(t);
  }, [onDismiss]);
  if (!visible) return null;
  return (
    <div
      role="status"
      className="fixed z-[var(--z-toast)] flex items-center gap-3 rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-3 shadow-[var(--shadow-float)]"
      style={{ insetInline: 16, bottom: 'calc(var(--dk-bottom-offset, 0px) + 16px + env(safe-area-inset-bottom))' }}
    >
      <p className="min-w-0 flex-1 text-small">نسخة جديدة من دكان جاهزة</p>
      <button type="button" onClick={onUpdate} className="btn btn-primary btn-sm">
        تحديث
      </button>
      <button
        type="button"
        onClick={() => { setVisible(false); onDismiss(); }}
        aria-label="إغلاق"
        className="flex h-11 w-11 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text-secondary)]"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
