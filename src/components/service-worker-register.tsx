'use client';

import { useCallback, useEffect, useState } from 'react';
import { UpdateBanner } from '@/components/ui/update-banner';
import { LightToaster, lightToast } from '@/components/ui/light-toast';
import {
  isPendingOrderSyncMessage,
  PENDING_ORDER_EVENT,
} from '@/lib/pwa-events';

/**
 * Registers the Service Worker on first app load (any page — public menu or dashboard).
 *
 * M6: sw.js now calls skipWaiting() on install so a new version takes over as
 * soon as it's ready (no need to close all tabs). To avoid a disruptive
 * mid-order reload, we never reload automatically — instead we watch for
 * `controllerchange` (the new SW took over) and surface a toast asking the
 * user to reload when convenient.
 */
export function ServiceWorkerRegister() {
  const [updateReady, setUpdateReady] = useState(false);
  const dismissUpdate = useCallback(() => setUpdateReady(false), []);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    // A FIRST-ever install is NOT an update. sw.js calls skipWaiting() on install
    // and clients.claim() on activate, so a page that had NO controller becomes
    // controlled and fires `controllerchange` as well — which used to show
    // «تحديث متوفر» to every first-time visitor (a QR-scanner on a clean profile:
    // measured on production, first load showed the toast, the reload did not).
    // Only a page that ALREADY had a controller can be looking at a replacement.
    const hadController = Boolean(navigator.serviceWorker.controller);

    const showUpdateToast = () => {
      // v2.0: a bottom banner that knows how much chrome sits under it, not a
      // top toast over the store header (F5/N21).
      setUpdateReady(true);
    };

    // New SW took control (skipWaiting fired) — prompt, don't auto-reload.
    // Guarded: the first-ever install also fires this (see hadController above),
    // and that is not an update.
    const handleControllerChange = () => {
      if (hadController) showUpdateToast();
    };
    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

    const handleMessage = (event: MessageEvent<unknown>) => {
      if (!isPendingOrderSyncMessage(event.data)) return;

      window.dispatchEvent(
        new CustomEvent(PENDING_ORDER_EVENT, { detail: event.data })
      );
      if (event.data.type === 'PENDING_ORDER_SUBMITTED') {
        lightToast.success('تم إرسال الطلب المؤجل بنجاح');
      } else {
        lightToast.error(event.data.error);
      }
    };
    navigator.serviceWorker.addEventListener('message', handleMessage);

    navigator.serviceWorker
      .register('/sw.js')
      .catch(() => {}); // silent — PWA is progressive enhancement

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      navigator.serviceWorker.removeEventListener('message', handleMessage);
    };
  }, []);

  // The light toaster is mounted here, not in a page: a queued order can sync on
  // ANY page (the menu a customer is holding, or the dashboard), and this component
  // is the one thing present everywhere. It replaces sonner on the public half.
  return (
    <>
      {updateReady ? (
        <UpdateBanner onUpdate={() => window.location.reload()} onDismiss={dismissUpdate} />
      ) : null}
      <LightToaster />
    </>
  );
}
