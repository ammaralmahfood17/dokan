'use client';

// Phase 8 — the staff side of the queue (Wave 2): who is waiting, who was called,
// and one button per state change. Same discipline as the rest of the dashboard:
// the RPC decides, this screen translates.
import { useCallback, useEffect, useState } from 'react';
import { Bell, Check, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { Num } from '@/components/ui/money';

type Entry = {
  id: string;
  phone: string;
  name: string | null;
  party_size: number;
  status: 'waiting' | 'called';
  created_at: string;
};

async function fetchEntries(projectId: string): Promise<Entry[]> {
  const supabase = createClient();
  const { data } = await supabase
    .from('waitlist_entries')
    .select('id, phone, name, party_size, status, created_at')
    .eq('project_id', projectId)
    .in('status', ['waiting', 'called'])
    .order('created_at');
  return (data ?? []) as Entry[];
}

export function WaitlistClient({ projectId }: { projectId: string }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  // Reads are async, and the interval is the shop's live view. The `cancelled` flag
  // is the repo's pattern for a deferred read that must not write after unmount.
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      const rows = await fetchEntries(projectId);
      if (!cancelled) setEntries(rows);
    };
    void tick();
    const id = setInterval(() => void tick(), 20000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [projectId]);

  const reload = useCallback(async () => {
    setEntries(await fetchEntries(projectId));
  }, [projectId]);

  async function advance(entry: Entry, action: 'call' | 'seat' | 'no_show') {
    setBusy(entry.id + action);
    const supabase = createClient();
    try {
      const { error } = await supabase.rpc('waitlist_advance', {
        p_entry_id: entry.id,
        p_action: action,
      });
      if (error) {
        if (error.message.includes('BAD_TRANSITION')) toast.error('الحالة تغيّرت — حدّث القائمة');
        else toast.error('ما قدرنا ننفّذ العملية');
        return;
      }
      await reload();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>قائمة الانتظار</h1>
          <p>سجّل الزبون من رابطه، ونداء الدور من هنا. القائمة تتحدّث كل 20 ثانية.</p>
        </div>
      </div>

      <section className="card">
        {entries.length === 0 ? (
          <p className="text-label text-[var(--color-text-tertiary)]">
            لا أحد في الانتظار الآن.
          </p>
        ) : (
          <ul className="list-none divide-y divide-[var(--color-border)] p-0">
            {entries.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-label font-semibold text-[var(--color-text)]">
                    {e.name || 'زبون'}{' '}
                    <span className="font-mono text-caption text-[var(--color-text-secondary)]" dir="ltr">
                      {e.phone}
                    </span>
                  </p>
                  <p className="text-caption text-[var(--color-text-tertiary)]">
                    <Num>{e.party_size}</Num> {e.party_size === 1 ? 'شخص' : 'أشخاص'} ·{' '}
                    {e.status === 'waiting' ? 'في الانتظار' : 'تم النداء'}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {e.status === 'waiting' && (
                    <Button
                      variant="primary"
                      onClick={() => void advance(e, 'call')}
                      disabled={busy !== null}
                    >
                      <Bell className="h-4 w-4" aria-hidden="true" />
                      نداء
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    onClick={() => void advance(e, 'seat')}
                    disabled={busy !== null}
                  >
                    <Check className="h-4 w-4" aria-hidden="true" />
                    جلس
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => void advance(e, 'no_show')}
                    disabled={busy !== null}
                  >
                    <UserX className="h-4 w-4" aria-hidden="true" />
                    لم يحضر
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}