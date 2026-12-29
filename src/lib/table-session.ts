import type { createClient } from '@/lib/supabase/client';

/**
 * Did the DATABASE release this table on its own?
 *
 * Migration 20261229090000 closes a session that asked for the bill and has
 * nothing live or unpaid. The cashier's drawer is the one place that must say so:
 * the rows on screen are still loaded, so without this the person who collected
 * the last guest's bill cannot tell «الطاولة تحررت» from «بعدها تحتاج إغلاق».
 */
export async function sessionReleasedAutomatically(
  supabase: ReturnType<typeof createClient>,
  sessionId: string | null
): Promise<boolean> {
  if (!sessionId) return false;
  const { data } = await supabase
    .from('table_sessions')
    .select('closed_at, closed_automatically')
    .eq('id', sessionId)
    .maybeSingle();
  return Boolean(data?.closed_at && data.closed_automatically);
}
