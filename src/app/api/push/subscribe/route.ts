import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { checkPushEndpoint } from '@/lib/push-endpoint';
import { createAdminClient } from '@/lib/supabase/admin';

async function db() {
  return await createClient();
}

/**
 * POST /api/push/subscribe
 * Save a push subscription for the current user + project
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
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
    const body = rawBody as {
      projectId: string;
      subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
    };

    if (!body.projectId || !body.subscription?.endpoint) {
      return NextResponse.json({ error: 'بيانات ناقصة' }, { status: 400 });
    }

    // audit T2 #10: the key material was unvalidated (a missing p256dh became a NOT NULL
    // violation -> 500) and nothing bounded how many subscriptions one staff member could
    // create. Both are cheap to close here.
    const sub = body.subscription;
    // C2: the endpoint is a URL the server posts to on every order — it must be a real push
    // service over https, not an internal/metadata address an authenticated staff account picked.
    const endpointCheck = checkPushEndpoint(sub.endpoint);
    if (!endpointCheck.ok) {
      return NextResponse.json({ error: 'بيانات الاشتراك غير صالحة' }, { status: 400 });
    }
    const malformed =
      typeof sub.keys?.p256dh !== 'string' ||
      sub.keys.p256dh.length === 0 ||
      sub.keys.p256dh.length > 200 ||
      typeof sub.keys?.auth !== 'string' ||
      sub.keys.auth.length === 0 ||
      sub.keys.auth.length > 100;
    if (malformed) {
      // An EMPTY key row used to be stored and then rejected by every send, so
      // the device looked subscribed while receiving nothing (and, alone in the
      // project, fired an «ALL deliveries failed» error on every order).
      return NextResponse.json({ error: 'بيانات الاشتراك غير صالحة' }, { status: 400 });
    }

    const perUser = await rateLimit(`push:${user.id}`, {
      limit: 10,
      windowMs: 60 * 60 * 1000,
      keyPrefix: 'push-subscribe',
    });
    if (!perUser.allowed) {
      const res = createRateLimitResponse(perUser.resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    // Verify the user is a staff member of the target project — otherwise any
    // authenticated user could subscribe to any project's notifications.
    const { data: membership } = await supabase
      .from('staff_members')
      .select('project_id')
      .eq('user_id', user.id)
      .eq('project_id', body.projectId)
      .maybeSingle();

    if (!membership) {
      return NextResponse.json({ error: 'غير مصرح' }, { status: 403 });
    }

    const { error } = await (await db())
      .from('push_subscriptions')
      .insert({
        project_id: body.projectId,
        user_id: user.id,
        // Normalised form (URL#toString) — the same string the check validated.
        endpoint: endpointCheck.endpoint,
        p256dh: body.subscription.keys.p256dh,
        auth: body.subscription.keys.auth,
        user_agent: request.headers.get('user-agent')?.slice(0, 200) || null,
      });

    if (error) {
      if (error.message?.includes('unique') || error.code === '23505') {
        // H4 (audit 2026-11-30): push_subscriptions is UNIQUE(endpoint) and a shared tablet
        // reuses the same endpoint across sign-ins. Answering «already subscribed» left the row
        // bound to the PREVIOUS user/project, so this staff member silently got nothing while
        // the previous tenant kept receiving this store's alerts. Re-bind it (membership above
        // is already verified) instead of pretending success.
        const { error: relinkErr } = await createAdminClient()
          .from('push_subscriptions')
          .update({
            project_id: body.projectId,
            user_id: user.id,
            p256dh: sub.keys.p256dh,
            auth: sub.keys.auth,
            user_agent: request.headers.get('user-agent')?.slice(0, 200) || null,
          })
          .eq('endpoint', endpointCheck.endpoint);
        if (relinkErr) {
          console.error('[Push Subscribe] re-link failed', relinkErr);
          return NextResponse.json({ error: 'فشل الحفظ' }, { status: 500 });
        }
        return NextResponse.json({ success: true, message: 'تم ربط الإشعارات بهذا الجهاز' });
      }
      console.error('[Push Subscribe]', error);
      return NextResponse.json({ error: 'فشل الحفظ' }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[Push Subscribe]', err);
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
