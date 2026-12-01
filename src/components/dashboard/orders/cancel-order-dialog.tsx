'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';

/** F2 (audit 2026-11-30): cancelling an order requires a REASON the customer can read. */
const QUICK_REASONS = ['نفد الصنف', 'طلب الزبون', 'خطأ في الإدخال'];

export function CancelOrderDialog({
  orderId,
  orderNumber,
  onClose,
  onCancelled,
}: {
  orderId: string;
  orderNumber: number;
  onClose: () => void;
  onCancelled: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    const trimmed = reason.trim();
    if (!trimmed || trimmed.length > 300) return;
    setBusy(true);
    try {
      const res = await fetch('/api/pos/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, reason: trimmed }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(data?.error || 'فشل الإلغاء');
        return;
      }
      toast.success(`أُلغي الطلب #${orderNumber}`);
      onCancelled();
    } catch {
      toast.error('تعذّر الاتصال');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`إلغاء الطلب #${orderNumber}`} onClose={onClose}>
      <p className="mb-3 text-small text-[var(--color-text-secondary)]">
        الإلغاء يرجع المخزون ويظهر السبب لشاشة الزبون — اختَر سببًا أو اكتبه.
      </p>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {QUICK_REASONS.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setReason(r)}
            className="min-h-9 rounded-full border border-[var(--color-border-strong)] px-3 text-caption font-semibold text-[var(--color-text)] hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-tint)]"
          >
            {r}
          </button>
        ))}
      </div>
      <textarea
        autoFocus
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={300}
        rows={3}
        className="input w-full resize-none"
        placeholder="سبب الإلغاء (مطلوب)"
      />
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>
          تراجع
        </Button>
        <Button variant="danger" size="sm" onClick={() => void submit()} disabled={busy || !reason.trim()}>
          تأكيد الإلغاء
        </Button>
      </div>
    </Modal>
  );
}
