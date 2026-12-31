import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/ip';
import { publicProjectId } from '@/lib/public-project-id';
import { avgPrepMinutes, queueSnapshot } from '@/lib/queue-snapshot';
import { waitEstimate } from '@/lib/wait-estimate';

/**
 * «كم الانتظار الحين؟» — the queue-aware estimate BEFORE ordering (PROD-02a).
 *
 * Same arithmetic as the post-order screen (src/lib/wait-estimate.ts + the shared
 * queue snapshot), so the promise made on the menu and the countdown after the
 * order can never contradict each other.
 *
 * Public and read-only. It exposes only numbers: how many orders are in the
 * kitchen, the estimate in minutes and the busy flag. No name, no total, no id.
 * Cached for 20–60s inside queue-snapshot, and rate-limited per IP + per store.
 */
export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url);
    const slug = url.searchParams.get('projectSlug') ?? '';
    if (!slug || slug.length > 100) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }

    const ip = getClientIp(request);
    const [ipLimit, slugLimit] = await Promise.all([
      rateLimit(`ip:${ip}`, { limit: 120, windowMs: 60_000, keyPrefix: 'wait-estimate-ip' }),
      rateLimit(slug, { limit: 600, windowMs: 60_000, keyPrefix: 'wait-estimate' }),
    ]);
    if (!ipLimit.allowed || !slugLimit.allowed) {
      const res = createRateLimitResponse((!ipLimit.allowed ? ipLimit : slugLimit).resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    const admin = createAdminClient();
    const projectId = await publicProjectId(admin, slug);
    if (!projectId) return NextResponse.json({ error: 'غير موجود' }, { status: 404 });

    const [baseMinutes, snapshot] = await Promise.all([
      avgPrepMinutes(admin, projectId),
      queueSnapshot(admin, projectId),
    ]);
    const ahead = snapshot.openCreated.length;
    const est = waitEstimate({ baseMinutes, ahead, served: snapshot.served });

    return NextResponse.json({
      etaMinutes: est?.etaMinutes ?? null,
      busy: est?.busy ?? false,
      ahead,
    });
  } catch {
    // The estimate is a courtesy; a failure says "unknown" and the menu still works.
    return NextResponse.json({ etaMinutes: null, busy: false, ahead: 0 });
  }
}
