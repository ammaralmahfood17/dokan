'use client';

// Phase 2b — «المحطات»: the kitchen's own division of labour, set by the owner, not
// guessed by the app. A café never opens this dialog; a restaurant names بار / مشوي /
// مقبلات once and every dish then carries a route.
//
// Deleting is SAFE by construction: both foreign keys are ON DELETE SET NULL, so a
// station that goes away leaves its dishes and its tickets in place — it only means
// «the single board» again. That is why there is no «are you sure?» gauntlet here, and
// why the copy says what will happen rather than scaring the owner.

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Modal } from '@/components/ui/modal';

export type Station = { id: string; name: string };
type StationRow = Station & { position: number; is_active: boolean };

export function StationsDialog({
  projectId,
  onClose,
  onChanged,
}: {
  projectId: string;
  onClose: () => void;
  onChanged: (stations: Station[]) => void;
}) {
  const [rows, setRows] = useState<StationRow[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const publish = useCallback(
    (all: StationRow[]) => {
      setRows(all);
      onChanged(
        all
          .filter((s) => s.is_active)
          .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'ar'))
          .map((s) => ({ id: s.id, name: s.name }))
      );
    },
    [onChanged]
  );

  const load = useCallback(async () => {
    const supabase = createClient();
    const { data, error } = await supabase
      .from('kitchen_stations')
      .select('id, name, position, is_active')
      .eq('project_id', projectId)
      .order('position', { ascending: true })
      .order('name', { ascending: true });
    if (error) {
      toast.error('فشل تحميل المحطات');
      return;
    }
    publish((data ?? []) as StationRow[]);
  }, [projectId, publish]);

  // The dialog opens on demand, so the read happens here rather than on every KDS load.
  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const value = name.trim();
    if (!value || busy) return;
    if (rows.some((r) => r.name === value)) {
      toast.error('اسم المحطة موجود');
      return;
    }
    setBusy(true);
    const supabase = createClient();
    const position = rows.reduce((max, r) => Math.max(max, r.position), -1) + 1;
    const { error } = await supabase
      .from('kitchen_stations')
      .insert({ project_id: projectId, name: value, position });
    setBusy(false);
    if (error) {
      toast.error('فشل إنشاء المحطة');
      return;
    }
    setName('');
    await load();
  }

  async function toggle(row: StationRow) {
    const supabase = createClient();
    const { error } = await supabase
      .from('kitchen_stations')
      .update({ is_active: !row.is_active })
      .eq('id', row.id);
    if (error) {
      toast.error('فشل تحديث المحطة');
      return;
    }
    await load();
  }

  async function remove(row: StationRow) {
    const supabase = createClient();
    const { error } = await supabase.from('kitchen_stations').delete().eq('id', row.id);
    if (error) {
      // 23503 is the only expected refusal, and it cannot happen here: both FKs are
      // SET NULL. Anything else is a real fault worth showing.
      toast.error('فشل حذف المحطة');
      return;
    }
    await load();
  }

  return (
    <Modal title="محطات المطبخ" onClose={onClose}>
      <p className="mb-3 text-caption text-[var(--color-text-secondary)]">
        المحطة تقسم التذكرة: البار يستلم الشاي، والمشوي يستلم الدجاج، وكل واحد يخرج طبقه
        دون أن يلمس تذكرة الثاني. الطبق بلا محطة يروح لأول محطة في القائمة.
      </p>

      <form onSubmit={add} className="mb-4 flex gap-2">
        <label htmlFor="station-name" className="sr-only">
          اسم المحطة
        </label>
        <input
          id="station-name"
          className="input flex-1"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="مثال: بار، مشوي، مقبلات"
          maxLength={40}
        />
        <button
          type="submit"
          disabled={busy || !name.trim()}
          className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-label font-bold text-[var(--color-on-primary)] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          إضافة
        </button>
      </form>

      {rows.length === 0 ? (
        <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--color-border)] p-4 text-center text-caption text-[var(--color-text-tertiary)]">
          لا محطات — المطبخ يعمل بلوحة واحدة، وهذا صحيح لكثير من المقاهي.
        </p>
      ) : (
        <ul className="list-none space-y-2 p-0">
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] px-3 py-2"
            >
              <span
                className={`min-w-0 flex-1 truncate text-label font-semibold ${
                  row.is_active ? 'text-[var(--color-text)]' : 'text-[var(--color-text-tertiary)] line-through'
                }`}
              >
                {row.name}
              </span>
              <button
                type="button"
                onClick={() => void toggle(row)}
                className="flex min-h-11 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] px-2 text-caption font-semibold text-[var(--color-text-secondary)]"
                aria-pressed={!row.is_active}
                title={row.is_active ? 'إيقاف المحطة مؤقتاً' : 'إعادة تشغيل المحطة'}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                {row.is_active ? 'إيقاف' : 'تشغيل'}
              </button>
              <button
                type="button"
                onClick={() => void remove(row)}
                className="flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border)] text-[var(--color-danger)]"
                aria-label={`حذف محطة ${row.name}`}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-3 text-caption text-[var(--color-text-tertiary)]">
        حذف محطة لا يحذف أطباقها ولا تذاكرها — ترجع للوحة الواحدة.
      </p>
    </Modal>
  );
}
