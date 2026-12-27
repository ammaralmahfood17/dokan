import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { checkPushEndpoint } from '@/lib/push-endpoint';

/**
 * POST /api/push/resubscribe — re-point a rotated push endpoint (audit 2026-12-27 §7).
 *
 * The browser rotates a push endpoint on its own schedule (and after long silence), and the
 * only signal is the service worker's `pushsubscriptionchange` event. Without this route the
 * server keeps POSTing to the endpoint it stored, which no longer exists: the merchant sees
 * «الإشعارات مفعّلة» and receives nothing, silently.
 *
 * The worker knows the OLD endpoint (it is handed the old subscription) but not which
 * projects that endpoint served — the rows do. So the update is keyed on
 * (user_id, old endpoint) and matched rows take the new endpoint and its keys. Idempotent:
 * a repeat with the same pair touches the same rows.
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    // A signed-out device has nothing to re-point; the next subscribe() sets it up again.
    if (!user) return NextResponse.json({ ok: false }, { status: 401 });

    const body = (await request.json().catch(() => null)) as {
      oldEndpoint?: string | null;
      subscription?: { endpoint: string; keys: { p256dh: string; auth: string } };
    } | null;

    const sub = body?.subscription;
    const oldEndpoint = typeof body?.oldEndpoint === 'string' ? body.oldEndpoint : null;
    if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) {
      return NextResponse.json({ error: 'بيانات ناقصة' }, { status: 400 });
    }
    if (!oldEndpoint) {
      // Nothing to migrate: the client will re-subscribe through /api/push/subscribe.
      return NextResponse.json({ ok: true, moved: 0 });
    }

    // Same SSRF rule as the subscribe route: the endpoint is a URL the server will POST to.
    const endpointCheck = checkPushEndpoint(sub.endpoint);
    if (!endpointCheck.ok) {
      return NextResponse.json({ error: 'بيانات الاشتراك غير صالحة' }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data, error } = await admin
      .from('push_subscriptions')
      .update({ endpoint: endpointCheck.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth })
      .eq('user_id', user.id)
      .eq('endpoint', oldEndpoint)
      .select('id');

    if (error) {
      console.error('[Push] resubscribe failed', error.message);
      return NextResponse.json({ error: 'تعذّر تحديث الاشتراك' }, { status: 500 });
    }
    return NextResponse.json({ ok: true, moved: data?.length ?? 0 });
  } catch (err) {
    console.error('[Push] resubscribe threw', err);
    return NextResponse.json({ error: 'خطأ غير متوقع' }, { status: 500 });
  }
}
