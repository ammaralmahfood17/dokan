import { NextRequest, NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import * as Sentry from '@sentry/nextjs';
import { createClient } from '@/lib/supabase/server';
import { isUuid } from '@/lib/api/handler';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';

/**
 * POST /api/revalidate-menu
 * Body: { projectId: string }
 *
 * M5: invalidates the public menu cache for one project after a product /
 * category mutation in the dashboard. Auth-gated: only members of the project
 * can trigger it (matches the same RLS membership rule the dashboard uses).
 */
export async function POST(request: NextRequest) {
  try {
    const userClient = await createClient();
    const {
      data: { user },
    } = await userClient.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'غير مصرح' }, { status: 401 });
    }

        // audit follow-up: a non-JSON body made request.json() throw and the catch-all
    // answered 500 + Sentry noise for input nobody validated. Same shape as the
    // verified public/order fix (W1).
    const rawBody = await request.json().catch(() => null);
    if (rawBody === null || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }
    const body = rawBody as { projectId?: string };
    // B-12: validated as a uuid, not merely as a string — a non-uuid reached the query, came back
    // as a PostgREST 400, and this route turned that into a 500 + a Sentry event.
    if (!isUuid(body.projectId)) {
      return NextResponse.json({ error: 'projectId مطلوب' }, { status: 400 });
    }

    // H3 (audit 2026-11-30): the endpoint had no limiter at all, so one member could purge a
    // store's menu cache in a loop and force a rebuild (a DB round trip) on every scan.
    const limit = await rateLimit(`revalidate-menu:${user.id}`, {
      limit: 60,
      windowMs: 60 * 1000,
      keyPrefix: 'revalidate-menu',
    });
    if (!limit.allowed) {
      const res = createRateLimitResponse(limit.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    // Must be a member of this project — never let any logged-in user purge
    // another tenant's menu cache.
    const { data: membership } = await userClient
      .from('staff_members')
      .select('id, role')
      .eq('project_id', body.projectId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!membership || (membership.role !== 'owner' && membership.role !== 'manager')) {
      return NextResponse.json({ error: 'غير مصرح' }, { status: 403 });
    }

    
    // `expire: 0` expires the tag IMMEDIATELY, so the next request rebuilds.

    // The previous `'max'` profile is stale-while-revalidate: the first

    // visitor after an edit still got the OLD menu, and only the one after

    // them saw the change. For a merchant editing a price or hiding an item

    // that delay is a sale sold at the wrong price.

    revalidateTag(`menu-${body.projectId}`, { expire: 0 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    Sentry.captureException(err);
    return NextResponse.json({ error: 'خطأ في الخادم' }, { status: 500 });
  }
}
