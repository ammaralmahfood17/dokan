import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { queueOwnerAlert } from '@/lib/notifications';

/**
 * GET    /api/whatsapp/link?projectId=…   → destinations + last delivery state
 * POST   /api/whatsapp/link               → { projectId, phone, test? }
 * DELETE /api/whatsapp/link               → { projectId, id }
 *
 * The phone is the only thing Dokan stores; delivery happens in the notifier
 * worker through the `notifications` outbox, so this route never talks to a
 * WhatsApp provider. `test: true` enqueues a real alert — a green tick means a
 * phone actually buzzed, not that a row was written.
 */

const PHONE_RE = /^[0-9]{8,15}$/;

/** Digits only, international format: `<phone>@c.us` on the gateway, same digits on Cloud API. */
function normalisePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/[^0-9]/g, '');
  return PHONE_RE.test(digits) ? digits : null;
}

async function requireMembership(projectId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: 'غير مصرح' }, { status: 401 }) };

  const { data: membership } = await supabase
    .from('staff_members')
    .select('project_id, role')
    .eq('user_id', user.id)
    .eq('project_id', projectId)
    .maybeSingle();

  if (!membership) return { error: NextResponse.json({ error: 'غير مصرح' }, { status: 403 }) };

  // The alert destination is the owner's own number: a kitchen account must not
  // be able to reroute or silence it.
  if (membership.role !== 'owner' && membership.role !== 'manager') {
    return {
      error: NextResponse.json(
        { error: 'غير مصرح — يتطلب صلاحية مالك أو مدير' },
        { status: 403 }
      ),
    };
  }

  return { supabase, user };
}

export async function GET(request: NextRequest) {
  const projectId = request.nextUrl.searchParams.get('projectId');
  if (!projectId) return NextResponse.json({ error: 'بيانات ناقصة' }, { status: 400 });

  const auth = await requireMembership(projectId);
  if ('error' in auth) return auth.error;

  const { data, error } = await auth.supabase
    .from('whatsapp_links')
    .select('id, phone, created_at, last_delivery_at, last_error')
    .eq('project_id', projectId)
    .order('created_at');

  if (error) {
    Sentry.captureException(error, { tags: { area: 'whatsapp-link', op: 'list' } });
    return NextResponse.json({ error: 'تعذر تحميل الأرقام' }, { status: 500 });
  }
  return NextResponse.json({ links: data ?? [] });
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    projectId?: string;
    phone?: string;
    test?: boolean;
  } | null;
  if (!body?.projectId) return NextResponse.json({ error: 'بيانات ناقصة' }, { status: 400 });

  const auth = await requireMembership(body.projectId);
  if ('error' in auth) return auth.error;

  const phone = normalisePhone(body.phone);
  if (!phone) {
    return NextResponse.json(
      { error: 'رقم غير صالح — اكتبه بالصيغة الدولية (مثال 97366399099)' },
      { status: 400 }
    );
  }

  const { data, error } = await auth.supabase
    .from('whatsapp_links')
    .upsert(
      { project_id: body.projectId, phone, user_id: auth.user.id },
      { onConflict: 'project_id,phone' }
    )
    .select('id, phone')
    .single();

  if (error || !data) {
    Sentry.captureException(error ?? new Error('whatsapp_links upsert returned no row'), {
      tags: { area: 'whatsapp-link', op: 'upsert' },
    });
    return NextResponse.json({ error: 'تعذر حفظ الرقم' }, { status: 500 });
  }

  if (body.test) {
    // The worker stamps last_delivery_at / last_error on the link, so the UI can
    // show the real outcome of the test instead of the fact that we queued it.
    await queueOwnerAlert(
      body.projectId,
      'test',
      '🧪 تنبيه تجريبي من الإعدادات — لو وصلك هذا، تنبيهات واتساب تعمل. تجاهله.',
      `test:${Date.now()}`
    );
  }

  return NextResponse.json({ link: data });
}

export async function DELETE(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    projectId?: string;
    id?: string;
  } | null;
  if (!body?.projectId || !body.id) {
    return NextResponse.json({ error: 'بيانات ناقصة' }, { status: 400 });
  }

  const auth = await requireMembership(body.projectId);
  if ('error' in auth) return auth.error;

  // service_role on purpose: the link row is cleanup for an alert destination,
  // not a tenant-owned business record, and the RLS policy would also let a
  // demoted manager delete it.
  const admin = createAdminClient();
  const { error } = await admin
    .from('whatsapp_links')
    .delete()
    .eq('id', body.id)
    .eq('project_id', body.projectId);

  if (error) {
    Sentry.captureException(error, { tags: { area: 'whatsapp-link', op: 'delete' } });
    return NextResponse.json({ error: 'تعذر الحذف' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
