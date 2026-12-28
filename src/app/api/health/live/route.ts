import { NextResponse } from 'next/server';

/**
 * GET /api/health/live — liveness only, for the platform's health probe.
 *
 * Why this exists next to /api/health: Render fails a health check after 5s and then
 * restarts the instance. /api/health is a *dependency report* — it rate-limits and probes
 * Supabase with a 4s timeout — so when the box is busy (the image optimizer saturating a
 * free 0.5-vCPU instance) it legitimately exceeds that budget and the platform restarts a
 * server that is serving fine. That is a restart loop, not a diagnosis.
 *
 * This endpoint answers one question, "is this process answering HTTP?", and touches
 * nothing: no database, no rate limit, no env. The dependency breakdown stays at
 * /api/health where a monitor with a real timeout can afford to read it.
 */
export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json(
    { status: 'ok' },
    {
      status: 200,
      headers: {
        // Never cache a liveness answer: a stale "ok" would outlive the outage it reports.
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    }
  );
}
