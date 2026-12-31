'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { revalidateMenuCache } from '@/lib/products-utils';
import { Toggle } from '@/components/ui/toggle';
import { cn } from '@/lib/utils';

/**
 * «زر إيقاف وتشغيل المتجر» — one tap from any dashboard screen.
 *
 * The switch already existed inside Settings, but closing the shop is a RUSH-TIME
 * act: the owner is behind the counter with a queue, not filling a form and pressing
 * «حفظ التغييرات». This writes the same single column (`is_accepting_orders`) the
 * settings form writes, with the same cache purge, so the storefront flips within a
 * request instead of leaving customers ordering from a shop that stopped taking orders.
 *
 * The menu stays browsable by design: this stops ORDERS, not the storefront.
 */
export function StoreOrderingToggle({
  projectId,
  initialAccepting,
  className,
  compact = false,
}: {
  projectId: string;
  initialAccepting: boolean;
  className?: string;
  /** App-bar variant: at 320px the label steals the room the store name needs, and
   *  the a11y gate reads the ellipsised name as clipped text. The switch keeps its
   *  aria-label, so nothing is lost for a screen reader. */
  compact?: boolean;
}) {
  const router = useRouter();
  const [accepting, setAccepting] = useState(initialAccepting);
  const [busy, setBusy] = useState(false);


  async function change(next: boolean) {
    const previous = accepting;
    setAccepting(next); // optimistic: the switch must answer the finger immediately
    setBusy(true);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('projects')
        .update({ is_accepting_orders: next })
        .eq('id', projectId);
      if (error) {
        setAccepting(previous);
        toast.error('ما قدرنا نغيّر استقبال الطلبات — حاول مرة ثانية');
        return;
      }
      // The public menu is served from a tagged cache; without the purge the old
      // state can survive a full minute on the customer's phone.
      revalidateMenuCache(projectId);
      // The same column is also a form field in Settings. Refresh so a prefetched
      // or cached /dashboard/settings cannot show the previous value, and the app
      // bar switch re-mounts from the new server prop (key={String(accepting)}).
      router.refresh();
      toast.success(
        next ? 'المتجر يستقبل الطلبات' : 'تم إيقاف استقبال الطلبات — القائمة تبقى معروضة'
      );
    } catch {
      setAccepting(previous);
      toast.error('ما قدرنا نغيّر استقبال الطلبات — تحقق من الاتصال');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn('flex items-center gap-2', className)}>
      <span
        className={cn(
          'text-caption font-semibold',
          compact && 'hidden sm:inline',
          accepting
            ? 'text-[var(--color-text-secondary)]'
            : 'text-[var(--color-danger)]'
        )}
      >
        {accepting ? 'المتجر مفتوح' : 'الطلبات موقوفة'}
      </span>
      <Toggle
        checked={accepting}
        onChange={(next) => void change(next)}
        disabled={busy}
        aria-label="تشغيل أو إيقاف استقبال الطلبات"
      />
    </div>
  );
}
