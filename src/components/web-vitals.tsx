'use client';

import { useReportWebVitals } from 'next/web-vitals';
import { useEffect, useRef } from 'react';

type Beacon = { name: string; value: number; path: string };

/**
 * Collects Core Web Vitals in production and beacons them to /api/vitals.
 *
 * ONE request per page, not one per metric. The page used to POST every metric
 * separately (LCP, CLS, FCP, INP, TTFB — up to five function invocations per view),
 * and on 2026-12-21 /api/vitals was the single largest consumer of Vercel Fluid
 * Active CPU: 144 invocations and ~7 s of CPU in a 30-minute window at midnight.
 * Metrics are queued and flushed once, when the page is hidden or unloaded
 * (`pagehide`, plus `visibilitychange` for mobile tab switches).
 */
export function WebVitals() {
  const queue = useRef<Beacon[]>([]);

  useReportWebVitals((metric) => {
    if (process.env.NODE_ENV === 'development') {
      console.debug(`[WebVitals] ${metric.name}:`, metric.value);
      return;
    }
    queue.current.push({
      name: metric.name,
      value: metric.value,
      path: window.location.pathname,
    });
  });

  useEffect(() => {
    if (process.env.NODE_ENV === 'development') return;
    // 1 in 10 page views. Measured 2026-12-21: this beacon was the single largest
    // Active-CPU consumer on the Hobby team (144 calls / ~7s CPU in 30 min), and a
    // tenth of the samples is still a month of real medians.
    const sampled = Math.random() < 0.1;
    const flush = () => {
      const metrics = queue.current;
      queue.current = [];
      if (!sampled || metrics.length === 0) return;
      try {
        const body = JSON.stringify({ metrics });
        if (navigator.sendBeacon) {
          navigator.sendBeacon('/api/vitals', body);
        } else {
          void fetch('/api/vitals', { method: 'POST', body, keepalive: true });
        }
      } catch {
        // metrics are best-effort — never break the page
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  return null;
}
