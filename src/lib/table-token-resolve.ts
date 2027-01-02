import type { createAdminClient } from '@/lib/supabase/admin';
import { verifyTableSession } from '@/lib/table-link-token';

type Admin = ReturnType<typeof createAdminClient>;

/**
 * Resolve a signed storefront table link (`s.…`) to its table.
 *
 * The printed QR's token is permanent and resolved inside the database
 * (`resolve_table_by_token`); this one is derived, expires in two hours and is verified here.
 * Both paths answer the same shape and both refuse a slug that does not match the token, so
 * `/menu/table-9#k=<table 1>` stays a 404 whichever credential was used.
 */
export async function resolveSignedTable(
  supabase: Admin,
  token: string,
  projectId: string,
  projectSlug: string,
  tableSlug: string
): Promise<{ id: string; number: number; slug: string } | null> {
  const session = verifyTableSession(token);
  if (!session) return null;
  if (session.projectId !== projectId || session.projectSlug !== projectSlug) return null;
  const { data } = await supabase
    .from('tables')
    .select('id, number, slug')
    .eq('id', session.tableId)
    .eq('project_id', projectId)
    .eq('is_active', true)
    .maybeSingle();
  if (!data || data.slug !== tableSlug) return null;
  return data as { id: string; number: number; slug: string };
}
