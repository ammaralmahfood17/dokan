import { NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { rateLimit } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/ip';
import { createAdminClient } from '@/lib/supabase/admin';

/** Core Web Vitals whitelist — anything else is a forged beacon. */
const METRIC_NAMES = new Set(['LCP', 'CLS', 'INP', 'FCP', 'TTFB', 'FID']);

/**
 * Collects Core Web Vitals beacons (see src/components/web-vitals.tsx).
 *
 * Until 2026-09-26 this endpoint was a black hole: it validated the beacon,
 * rate-limited it, and then only wrote to a console.log that was gated behind
 * `NODE_ENV !== 'production'`. In production it therefore accepted the traffic
 * and stored nothing — every page view paid a network round-trip for zero data,
 * and the project had no performance telemetry at all. Migration 0015 adds the
 * `web_vitals` table; rows go there now, with the console line kept for local
 * debugging only.
 *
 * No IP, user id, session, referrer or user agent is persisted — only the app's
 * own route, the metric name and its value. The path is stripped of any query
 * string before it is stored, so a token or an email in a URL cannot land in
 * the table.
 */
export async function POST(request: Request) {
  try {
    const limit = await rateLimit(`ip:${getClientIp(request)}`, {
      // audit T2 #9: 240/min/IP let a single address insert ~345k rows/day into a shared
      // table. 60/min still covers a real page-view burst (one beacon per metric per load).
      limit: 60,
      windowMs: 60 * 1000,
      keyPrefix: 'vitals-ip',
    });
    if (!limit.allowed) {
      return NextResponse.json({ ok: true });
    }

    const body = await request.text();
    // A beacon is a handful of fields; anything larger is not a beacon. Cheap reject
    // before JSON.parse (audit T2 #9). One page now sends up to six metrics in one
    // request (`{ metrics: [...] }`), so the ceiling moved 512 -> 2048; the legacy
    // single-metric shape is still accepted for tabs that loaded the old bundle.
    if (body.length > 2048) {
      return NextResponse.json({ ok: true });
    }
    type Incoming = { name?: unknown; value?: unknown; path?: unknown };
    let parsed: { metrics?: Incoming[] } & Incoming | null = null;
    try { parsed = JSON.parse(body); } catch { /* ignore malformed */ }

    const incoming: Incoming[] = Array.isArray(parsed?.metrics)
      ? (parsed!.metrics as Incoming[]).slice(0, 8)
      : parsed?.name
        ? [parsed]
        : [];
    const rows: { path: string; metric: string; value_ms: number }[] = [];
    for (const item of incoming) {
      if (!item || typeof item.name !== 'string' || !METRIC_NAMES.has(item.name)) continue;
      if (typeof item.value !== 'number' || !Number.isFinite(item.value)) continue;
      // Only the pathname. A beacon URL like /menu?table=1&token=… must not
      // persist the query — this is the one place raw client input reaches
      // storage, so it is trimmed and stripped here.
      const rawPath = typeof item.path === 'string' ? item.path : '/';
      // Integer milliseconds. CLS is reported by the browser as a unitless
      // ratio; web-vitals.tsx already scales it ×1000, so clamping here keeps
      // a hostile beacon (1e308) from poisoning the aggregates.
      rows.push({
        path: (rawPath.split('?')[0] || '/').slice(0, 80),
        metric: item.name,
        value_ms: Math.max(0, Math.min(600_000, Math.round(item.value))),
      });
    }

    if (rows.length > 0) {
      if (process.env.NODE_ENV !== 'production') {
        for (const r of rows) console.log(`web-vitals ${r.metric} ${r.value_ms}ms path=${r.path}`);
      }

      const supabase = createAdminClient();
      const { error } = await supabase.from('web_vitals').insert(rows);
      if (error) {
        // Telemetry must never break the page, but a storage failure means the
        // endpoint is silently useless again — which is the exact bug this
        // change fixes. Report it so it can't regress unnoticed.
        Sentry.captureMessage(`[vitals] beacon insert failed: ${error.message}`, 'warning');
      }
    }
  } catch (err) {
    // never block the page on a metrics beacon
    Sentry.captureException(err);
  }

  return NextResponse.json({ ok: true });
}
