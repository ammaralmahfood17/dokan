import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __toastStore, lightToast } from '@/components/ui/light-toast';

/**
 * The menu's toast replaced sonner on the public route (2026-12-07). A toast that
 * silently never appears is the failure mode that matters: the customer taps «أضف»
 * and gets no confirmation, so they tap again. These tests pin the two behaviours
 * the menu relies on — it appears, and it goes away on its own — for both tones.
 */
describe('menu toast store', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    // Drain anything left over so one test cannot leak into the next.
    for (const t of __toastStore.getToasts()) {
      // no-op: the store clears when its timer fires
      void t;
    }
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it('publishes the message and notifies subscribers', () => {
    const seen = vi.fn();
    const unsubscribe = __toastStore.subscribe(seen);

    lightToast.success('أُضيف إلى السلة');

    expect(__toastStore.getToasts()).toHaveLength(1);
    expect(__toastStore.getToasts()[0]).toMatchObject({ kind: 'success', message: 'أُضيف إلى السلة' });
    expect(seen).toHaveBeenCalled();
    unsubscribe();
  });

  it('dismisses a success after its default 1600ms', () => {
    lightToast.success('تم');
    vi.advanceTimersByTime(1599);
    expect(__toastStore.getToasts()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(__toastStore.getToasts()).toHaveLength(0);
  });

  it('keeps an error up longer, and honours an explicit duration', () => {
    lightToast.error('تعذّر إرسال الطلب');
    vi.advanceTimersByTime(2000);
    expect(__toastStore.getToasts()).toHaveLength(1);
    vi.advanceTimersByTime(600);
    expect(__toastStore.getToasts()).toHaveLength(0);

    lightToast.success('سعر', { duration: 4000 });
    vi.advanceTimersByTime(3999);
    expect(__toastStore.getToasts()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(__toastStore.getToasts()).toHaveLength(0);
  });

  it('supports the neutral call form the price-change notice uses', () => {
    lightToast('تم تحديث سعر بعض الأصناف — المبلغ المعروض هو النهائي', { duration: 4000 });
    expect(__toastStore.getToasts()).toHaveLength(1);
    vi.advanceTimersByTime(4000);
    expect(__toastStore.getToasts()).toHaveLength(0);
  });
});
