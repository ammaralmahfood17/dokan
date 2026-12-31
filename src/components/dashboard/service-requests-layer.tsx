'use client';

// One listener for the whole dashboard. «طلب موظف / طلب فاتورة» from a table
// should reach the staff wherever they are — home, نقطة البيع, الطاولات, المنتجات —
// not only on the two screens that happened to subscribe. The kitchen board keeps
// its own copy (it also flashes the title and counts order alerts), so this layer
// stands down there.
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { toast } from 'sonner';
import { ServiceRequestsStrip } from '@/components/dashboard/service-requests-strip';
import {
  useKitchenServiceRequests,
  type ServiceRequestRow,
} from '@/components/dashboard/kitchen/use-kitchen-service-requests';
import { useKitchenAudio } from '@/components/dashboard/kitchen/use-kitchen-audio';

export function ServiceRequestsLayer({
  projectId,
  initialRequests = [],
}: {
  projectId: string;
  initialRequests?: ServiceRequestRow[];
}) {
  const pathname = usePathname() ?? '';
  const isKitchen = pathname.startsWith('/dashboard/kitchen');
  const { playChime } = useKitchenAudio();
  const { requests, approve, resolve, refresh } = useKitchenServiceRequests({
    projectId,
    initialRequests,
    enabled: !isKitchen,
    onNewRequest: (kind, tableNumber) => {
      playChime();
      try { navigator.vibrate?.(200); } catch {}
      toast.message(kind === 'waiter' ? 'طلب موظف' : 'طلب فاتورة', {
        description: tableNumber !== null ? `طاولة ${tableNumber}` : undefined,
      });
    },
  });

  // The layout stays mounted across SPA navigation, but the feed was paused while
  // the kitchen board owned it — re-read once on the way back.
  useEffect(() => {
    if (!isKitchen) void refresh();
  }, [isKitchen, refresh]);

  if (isKitchen) return null;
  return <ServiceRequestsStrip requests={requests} onApprove={approve} onResolve={resolve} />;
}
