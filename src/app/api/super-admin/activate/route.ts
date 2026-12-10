import { NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import * as Sentry from '@sentry/nextjs';
import { withSuperAdmin, isUuid } from '@/lib/api/handler';
import { logSuperAdminAction } from '@/lib/super-admin';

/**
 * POST /api/super-admin/activate?projectId=...
 *
 * The missing half of `deactivate` (audit 2026-12-10). Deactivation sets BOTH
 * `is_active = false` and `suspended_at = now()`; this route clears both, in one
 * RPC, so a store cannot come back «active but still suspended» — the state the
 * storefront gate actually reads. Super-admin only, re-checked at mutation time,
 * and logged like every other admin action.
 */
export const POST = withSuperAdmin('activate', async (request, { userId, admin }) => {
  const projectId = request.nextUrl.searchParams.get('projectId');
  if (!isUuid(projectId)) {
    return NextResponse.json({ error: 'projectId مطلوب (UUID)' }, { status: 400 });
  }

  const { data: project } = await admin
    .from('projects')
    .select('id, name, slug, is_active, suspended_at')
    .eq('id', projectId)
    .single();
  if (!project) return NextResponse.json({ error: 'المشروع غير موجود' }, { status: 404 });
  if (project.is_active && !project.suspended_at) {
    return NextResponse.json({ error: 'المشروع نشط أصلًا' }, { status: 409 });
  }

  const { error } = await admin.rpc('super_admin_activate_project', {
    p_project_id: projectId,
    p_caller_user_id: userId,
  });
  if (error) {
    Sentry.captureException(error);
    return NextResponse.json({ error: 'فشل التنشيط' }, { status: 500 });
  }

  await logSuperAdminAction({
    actorUserId: userId,
    action: 'project.activate',
    targetProjectId: projectId,
    metadata: { projectName: project.name, slug: project.slug },
  });

  // Same reasoning as deactivate: the storefront and the menu gate must see the
  // change now, not after the 60s unstable_cache window.
  revalidateTag(`menu-${projectId}`, { expire: 0 });
  revalidateTag(`store-${project.slug}`, { expire: 0 });

  return NextResponse.json({ ok: true });
});
