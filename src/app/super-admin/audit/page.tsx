import Link from 'next/link';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireSuperAdmin } from '@/lib/super-admin';
import type { Json } from '@/lib/database.types';

/**
 * Super-admin — audit log viewer (Phase A).
 * Filterable by actor email, action, and date range. Read-only, service_role.
 */
export const dynamic = 'force-dynamic';

const ACTION_LABELS: Record<string, string> = {
  'subscription.renew': 'تجديد اشتراك',
  'project.deactivate': 'إيقاف مشروع',
  'project.create': 'إنشاء مشروع',
  'project.archive': 'أرشفة مشروع',
  'project.hard_delete': 'حذف نهائي',
  'impersonation.start': 'بدء وضع الدعم',
  'impersonation.end': 'إنهاء وضع الدعم',
};

const dateFmt = new Intl.DateTimeFormat('ar', {
  numberingSystem: 'latn',
  timeZone: 'Asia/Bahrain',
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export default async function SuperAdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ actor?: string; action?: string; from?: string; to?: string }>;
}) {
  await requireSuperAdmin();
  const sp = await searchParams;

  const admin = createAdminClient();

  // Resolve actor email → user id (filters come in as emails).
  let actorUserId: string | null = null;
  if (sp.actor) {
    // H7: the lookup used the first 1000 users only, so an actor past that page never matched
    // and the filter silently returned everything. Page until found, with a hard stop.
    const wanted = sp.actor.toLowerCase();
    for (let page = 1; page <= 10; page += 1) {
      const { data } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      const hit = data?.users.find((u) => u.email?.toLowerCase() === wanted);
      if (hit) {
        actorUserId = hit.id;
        break;
      }
      if (!data?.users.length || data.users.length < 1000) break;
    }
  }

  let q = admin
    .from('super_admin_audit_log')
    .select('id, actor_user_id, action, target_project_id, target_user_id, metadata, created_at')
    .order('created_at', { ascending: false })
    .limit(300);

  // H7 (audit 2026-11-30): an actor email that no longer resolves fell through to "no filter",
  // so the page showed EVERY entry instead of an empty result — the operator saw rows that do
  // not belong to the filter they typed.
  if (sp.actor && !actorUserId) {
    q = q.eq('actor_user_id', '00000000-0000-0000-0000-000000000000');
  } else if (actorUserId) {
    q = q.eq('actor_user_id', actorUserId);
  }
  if (sp.action) q = q.eq('action', sp.action);
  const parseDay = (v: string, suffix: string): Date | null => {
    const d = new Date(`${v}${suffix}`);
    return Number.isNaN(d.getTime()) ? null : d;
  };
  if (sp.from) { const d = parseDay(sp.from, 'T00:00:00+03:00'); if (d) q = q.gte('created_at', d.toISOString()); }
  if (sp.to) { const d = parseDay(sp.to, 'T23:59:59+03:00'); if (d) q = q.lte('created_at', d.toISOString()); }

  const { data: logs } = await q;

  // Actor emails + target project names for display.
  const { data: users } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const emailById = new Map(users.users.map((u) => [u.id, u.email ?? '']));
  const projectIds = [...new Set((logs ?? []).map((l) => l.target_project_id as string | null).filter(Boolean))];
  const { data: projects } =
    projectIds.length > 0
      ? await admin.from('projects').select('id, name').in('id', projectIds as string[])
      : { data: [] };
  const projectNameById = new Map((projects ?? []).map((p) => [p.id as string, p.name as string]));

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-h1 font-bold">سجل العمليات</h1>
        <p className="text-caption text-[var(--color-text-secondary)]">
          كل إجراء من لوحة التحكم الرئيسية — من فعل ماذا ومتى
        </p>
      </div>

      <form method="get" className="mb-4 flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col gap-1 text-caption font-semibold">
          المنفّذ (إيميل)
          <input name="actor" defaultValue={sp.actor ?? ''} className="input h-9 w-52" placeholder="owner@…" maxLength={120} />
        </label>
        <label className="flex flex-col gap-1 text-caption font-semibold">
          الإجراء
          <select name="action" defaultValue={sp.action ?? ''} className="select h-9 w-44">
            <option value="">الكل</option>
            {Object.entries(ACTION_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-caption font-semibold">
          من
          <input type="date" name="from" defaultValue={sp.from ?? ''} className="input h-9" />
        </label>
        <label className="flex flex-col gap-1 text-caption font-semibold">
          إلى
          <input type="date" name="to" defaultValue={sp.to ?? ''} className="input h-9" />
        </label>
        <button type="submit" className="btn btn-primary h-9">
          فلترة
        </button>
        <Link href="/super-admin/audit" className="btn btn-ghost h-9">
          مسح
        </Link>
      </form>

      {/* A scroll container with no tabindex cannot be scrolled by keyboard alone
          (axe scrollable-region-focusable, serious). */}
      <div className="card overflow-x-auto" role="region" aria-label="سجل العمليات — جدول قابل للتمرير" tabIndex={0}>
        <table className="table-sticky-first w-full min-w-[720px] text-start text-sm">
          <thead>
            <tr className="border-b border-[var(--color-border)] text-caption text-[var(--color-text-secondary)]">
              <th className="px-3 py-2.5 font-semibold">الوقت</th>
              <th className="px-3 py-2.5 font-semibold">المنفّذ</th>
              <th className="px-3 py-2.5 font-semibold">الإجراء</th>
              <th className="px-3 py-2.5 font-semibold">المشروع</th>
              <th className="px-3 py-2.5 font-semibold">تفاصيل</th>
            </tr>
          </thead>
          <tbody>
            {(logs ?? []).map((l) => {
              const meta = (l.metadata ?? {}) as Record<string, unknown>;
              const detail = meta.projectName ?? meta.reason ?? meta.days
                ? JSON.stringify(meta)
                : '';
              return (
                <tr key={l.id as string} className="border-b border-[var(--color-border)] last:border-0">
                  <td className="px-3 py-2.5 whitespace-nowrap text-[var(--color-text-secondary)]">
                    {dateFmt.format(new Date(l.created_at as string))}
                  </td>
                  <td className="px-3 py-2.5" dir="ltr">
                    {emailById.get(l.actor_user_id as string) ?? '—'}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="font-bold">{ACTION_LABELS[l.action as string] ?? l.action}</span>
                  </td>
                  <td className="px-3 py-2.5 text-[var(--color-text-secondary)]">
                    {l.target_project_id ? projectNameById.get(l.target_project_id as string) ?? '—' : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-caption text-[var(--color-text-muted)]" dir="ltr">
                    {detail}
                  </td>
                </tr>
              );
            })}
            {(logs ?? []).length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-sm text-[var(--color-text-secondary)]">
                  لا سجلات مطابقة
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
