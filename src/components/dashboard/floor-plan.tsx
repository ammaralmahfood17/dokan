'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Armchair, Check, Download, Ellipsis, LayoutGrid, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import type { Table, TableBoardRow } from '@/lib/types';
import { chipSubline, tableState, OCCUPANCY_LABEL } from '@/lib/floor-plan';
import { formatMoney } from '@/lib/utils';
import { drawFloorPlan, planChips } from '@/lib/floor-plan-image';
import { toast } from 'sonner';

/**
 * «مخطط الصالة» — the visual floor plan, now DRIVEN BY SESSIONS.
 *
 * Restored from the 2026-10-13 build (reverted with that batch) and changed in
 * one place: occupancy used to be derived from active order statuses, so the
 * kitchen delivering the last order silently freed the table. Since migration
 * 20261023120000 the state comes from `table_board()`: an open table_session
 * means busy, `bill_requested_at` means awaiting bill, and only a staff close
 * makes a table free again.
 *
 * Coordinates stay on the 0..1000 abstract grid (`tables.pos_x/pos_y`), never
 * pixels: NULL = not placed yet, and the automatic layout is used until the
 * merchant drags a table. Position is DERIVED (drag override → stored → auto)
 * instead of mirrored into state — mirroring snaps a table back mid-drag on
 * every background refresh, and a synchronous setState in an effect is the
 * cascading render this repo's lint rejects.
 */

const GRID = 1000;
const CHIP_W = 18;
const CHIP_H = 13;

type Pos = { x: number; y: number };

function autoPositions(tables: Table[]): Map<string, Pos> {
  const cols = Math.max(1, Math.ceil(Math.sqrt(tables.length)));
  const rows = Math.max(1, Math.ceil(tables.length / cols));
  const out = new Map<string, Pos>();
  tables.forEach((t, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    out.set(t.id, {
      x: Math.round(((col + 0.5) / cols) * GRID),
      y: Math.round(((row + 0.5) / rows) * GRID),
    });
  });
  return out;
}

const clamp = (n: number) => Math.max(0, Math.min(GRID, Math.round(n)));

const CHIP_STYLE: Record<string, { background: string; border: string }> = {
  free: { background: 'var(--color-success-tint)', border: 'var(--color-success)' },
  busy: { background: 'var(--color-primary-tint)', border: 'var(--color-primary)' },
  awaiting_bill: { background: 'var(--color-warn-tint)', border: 'var(--color-warn)' },
  inactive: { background: 'var(--color-surface-sunken)', border: 'var(--color-border)' },
};

/** One figure in the shift summary strip above the plan. */
function SummaryStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number;
  tone?: 'warn';
}) {
  return (
    <div className="flex min-w-0 items-baseline gap-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2">
      <span className="text-caption text-[var(--color-text-secondary)]">{label}</span>
      <span
        className={`text-sm font-bold tabular-nums ${tone === 'warn' ? 'text-[var(--color-warn)]' : 'text-[var(--color-text)]'}`}
        dir="ltr"
      >
        {value}
      </span>
    </div>
  );
}

export function FloorPlan({
  projectId,
  tables,
  board,
  currency,
  onOpen,
  onChanged,
}: {
  projectId: string;
  tables: Table[];
  board: TableBoardRow[];
  currency: string;
  onOpen: (row: TableBoardRow) => void;
  onChanged: () => void;
}) {
  const [dragPositions, setDragPositions] = useState<Map<string, Pos>>(new Map());
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  /**
   * The plan is LOCKED by default: a tap opens a table and can never move it.
   * Dragging — pointer and arrow keys alike — exists only while the merchant
   * turns on «تحرير المخطط», so a finger that rolls a few pixels on the way to
   * a tap cannot silently rewrite the layout.
   */
  const [editing, setEditing] = useState(false);
  /**
   * The duration is computed AFTER mount, never during render: the server's
   * clock and the browser's differ, so rendering «12 د» on both sides is a
   * React #418 hydration mismatch (the same defect the kitchen board fixed).
   */
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const first = setTimeout(() => setNow(Date.now()), 0);
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);
  const canvasRef = useRef<HTMLDivElement>(null);
  const movedRef = useRef(false);
  // The drag flag is otherwise only cleared in onPointerDown, which early-returns
  // while not editing — so after a drag + «تم», every table click would be
  // swallowed until reload. Reset it when edit mode ends.
  useEffect(() => {
    if (!editing) movedRef.current = false;
  }, [editing]);
  /**
   * A tap is not a 0px gesture: a finger lands and rolls a pixel or two, and a
   * mouse click between down and up can emit a stray move. Treating ANY move as
   * a drag made the chip unopenable (measured: the drawer never opened in the
   * 2026-10-23 verification run). Four points is below a deliberate drag and
   * above hand jitter.
   */
  const downRef = useRef<{ x: number; y: number } | null>(null);

  const rows = useMemo(() => new Map(board.map((r) => [r.table_id, r])), [board]);
  const auto = useMemo(() => autoPositions(tables), [tables]);
  const stored = useMemo(() => {
    const m = new Map<string, Pos>();
    for (const t of tables) {
      if (t.pos_x != null && t.pos_y != null) m.set(t.id, { x: t.pos_x, y: t.pos_y });
    }
    return m;
  }, [tables]);

  const posOf = useCallback(
    (t: Table): Pos | undefined => dragPositions.get(t.id) ?? stored.get(t.id) ?? auto.get(t.id),
    [dragPositions, stored, auto]
  );

  /**
   * A store with two tables (one auto row) used to sit in the middle of a tall
   * 4:5 canvas — most of the card was empty. When every table is on the auto
   * layout and we are not editing, the canvas takes the compact height for a
   * single row; the chip has a 52px floor so a touch target never shrinks with
   * the canvas.
   */
  const autoCols = Math.max(1, Math.ceil(Math.sqrt(tables.length)));
  const autoRows = Math.max(1, Math.ceil(tables.length / autoCols));
  const compactPlan = autoRows === 1 && stored.size === 0 && dragPositions.size === 0 && !editing;

  const persist = useCallback(
    async (tableId: string, x: number, y: number) => {
      const supabase = createClient();
      const { error } = await supabase
        .from('tables')
        .update({ pos_x: x, pos_y: y })
        .eq('id', tableId)
        .eq('project_id', projectId);
      if (error) {
        toast.error('ما قدرنا نحفظ موضع الطاولة');
        return false;
      }
      return true;
    },
    [projectId]
  );

  // ---- drag -------------------------------------------------------------
  // Pointer events cover mouse + touch through one path; only in edit mode the
  // chip sets touch-action: none (or the browser scrolls instead of delivering
  // moves) and only then do the handlers get attached.
  function onPointerDown(e: React.PointerEvent, table: Table) {
    if (!editing) return;
    e.preventDefault();
    movedRef.current = false;
    downRef.current = { x: e.clientX, y: e.clientY };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    setDraggingId(table.id);
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!draggingId || !canvasRef.current) return;
    const down = downRef.current;
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) movedRef.current = true;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = clamp(((e.clientX - rect.left) / rect.width) * GRID);
    const y = clamp(((e.clientY - rect.top) / rect.height) * GRID);
    setDragPositions((prev) => new Map(prev).set(draggingId, { x, y }));
  }

  async function onPointerUp() {
    if (!draggingId) return;
    const id = draggingId;
    setDraggingId(null);
    const pos = dragPositions.get(id);
    if (!pos) return;
    const saved = await persist(id, pos.x, pos.y);
    if (!saved) {
      setDragPositions((prev) => {
        const next = new Map(prev);
        next.delete(id);
        return next;
      });
      return;
    }
    onChanged();
  }

  // ---- keyboard ---------------------------------------------------------
  // The chip is a real button, so a keyboard user can reach it; arrows move it
  // by 2% of the grid and the write is committed on keyup so holding a key does
  // not fire one UPDATE per auto-repeat.
  const nudgeRef = useRef<{ id: string; x: number; y: number } | null>(null);

  function onTileKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, table: Table) {
    const STEP = 20;
    const delta: Record<string, { dx: number; dy: number }> = {
      ArrowUp: { dx: 0, dy: -STEP },
      ArrowDown: { dx: 0, dy: STEP },
      ArrowLeft: { dx: -STEP, dy: 0 },
      ArrowRight: { dx: STEP, dy: 0 },
    };
    const d = delta[e.key];
    if (!d || !editing) return;
    e.preventDefault();
    const current = dragPositions.get(table.id) ?? posOf(table);
    if (!current) return;
    const x = clamp(current.x + d.dx);
    const y = clamp(current.y + d.dy);
    setDragPositions((prev) => new Map(prev).set(table.id, { x, y }));
    nudgeRef.current = { id: table.id, x, y };
  }

  async function onTileKeyUp(e: React.KeyboardEvent<HTMLButtonElement>, table: Table) {
    if (!e.key.startsWith('Arrow')) return;
    const pending = nudgeRef.current;
    if (!pending || pending.id !== table.id) return;
    nudgeRef.current = null;
    const saved = await persist(pending.id, pending.x, pending.y);
    if (!saved) {
      setDragPositions((prev) => {
        const next = new Map(prev);
        next.delete(pending.id);
        return next;
      });
      return;
    }
    onChanged();
  }

  /**
   * «تنزيل المخطط» — what a merchant prints for the pass or sends to a new hire.
   * Drawn on a canvas from the SAME resolved positions and the SAME state/total
   * the screen is showing, so the paper cannot disagree with the screen.
   */
  async function exportPng() {
    setExporting(true);
    try {
      const W = 2000;
      const H = 1500;
      const PAD = 60;
      const TOP = 140;
      const BOTTOM = 80;

      const positions = new Map<string, { x: number; y: number }>();
      for (const t of tables) {
        const p = posOf(t);
        if (p) positions.set(t.id, p);
      }

      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');

      const chips = planChips({
        tables: tables.map((t) => ({ id: t.id, number: t.number, seats: t.seats ?? null })),
        positions,
        stateOf: (id) => {
          const row = rows.get(id);
          return row ? tableState(row) : 'free';
        },
        subOf: (id) => {
          const row = rows.get(id);
          return row ? chipSubline(row, tableState(row), now ?? Date.now()) : null;
        },
        width: W,
        height: H,
        padding: PAD,
        topInset: TOP,
        bottomInset: BOTTOM,
      });

      drawFloorPlan(
        ctx,
        chips,
        { title: 'مخطط الصالة', subtitle: new Date().toLocaleDateString('ar-BH', { timeZone: 'Asia/Bahrain' }) },
        { width: W, height: H, padding: PAD, topInset: TOP, bottomInset: BOTTOM }
      );

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('toBlob returned null');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `floor-plan-${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bahrain' })}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('نزّلنا المخطط');
    } catch (err) {
      console.error('[FloorPlan] export failed', err);
      toast.error('ما قدرنا نصدّر المخطط');
    } finally {
      setExporting(false);
    }
  }

  async function clearLayout() {
    setBusy(true);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('tables')
        .update({ pos_x: null, pos_y: null })
        .eq('project_id', projectId);
      if (error) {
        toast.error('ما قدرنا نرجع الترتيب التلقائي');
        return;
      }
      setDragPositions(new Map());
      toast.success('رجعنا الترتيب التلقائي');
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  if (!tables.length) {
    return (
      <div className="card empty">
        <h2 className="mb-2 text-base font-bold text-[var(--color-text)]">ما فيه طاولات بعد</h2>
        <p className="text-sm">أضف طاولات أول، وبعدين رتّبها على المخطط.</p>
      </div>
    );
  }

  const busyCount = board.filter((r) => r.session_id).length;
  const awaitingBill = board.filter((r) => r.bill_requested_at).length;
  const totalUnpaid = board.reduce((sum, r) => sum + (r.unpaid_amount ?? 0), 0);

  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2">
        <SummaryStat label="مشغولة" value={busyCount} />
        <SummaryStat label="بانتظار الفاتورة" value={awaitingBill} />
        <SummaryStat label="غير محصَّل" value={formatMoney(totalUnpaid, currency)} tone={totalUnpaid > 0 ? 'warn' : undefined} />
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-caption text-[var(--color-text-secondary)]">
          {editing
            ? 'اسحب الطاولة على مكانها — الحفظ تلقائي. ومن الكيبورد: ركّز الطاولة وحرّكها بالأسهم، وEnter يفتح جلستها.'
            : 'اضغط على الطاولة لفتح جلستها. لترتيب المخطط اضغط «تحرير المخطط».'}
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant={editing ? 'primary' : 'ghost'}
            size="sm"
            className="min-h-12"
            onClick={() => setEditing((v) => !v)}
            aria-pressed={editing}
          >
            {editing ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
            {editing ? 'تم' : 'تحرير المخطط'}
          </Button>
          {/* The two less-frequent actions collapse into one «⋯» menu on a phone. */}
          <details className="relative sm:hidden">
            <summary
              aria-label="خيارات المخطط"
              className="flex h-12 w-12 cursor-pointer list-none items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text-secondary)]"
            >
              <Ellipsis className="h-4 w-4" aria-hidden="true" />
            </summary>
            <div className="absolute end-0 z-[var(--z-dropdown)] mt-1 flex w-48 flex-col rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-1 shadow-float">
              <button
                type="button"
                onClick={() => void exportPng()}
                disabled={exporting}
                className="flex min-h-12 items-center gap-2 rounded-[var(--radius-sm)] px-3 text-start text-label font-semibold text-[var(--color-text)] hover:bg-[var(--color-hover)] disabled:opacity-50"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                تنزيل المخطط
              </button>
              <button
                type="button"
                onClick={() => void clearLayout()}
                disabled={busy}
                className="flex min-h-12 items-center gap-2 rounded-[var(--radius-sm)] px-3 text-start text-label font-semibold text-[var(--color-text)] hover:bg-[var(--color-hover)] disabled:opacity-50"
              >
                <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                ترتيب تلقائي
              </button>
            </div>
          </details>
          <div className="hidden gap-2 sm:flex">
            <Button variant="ghost" size="sm" className="min-h-12" onClick={() => void exportPng()} disabled={exporting}>
              <Download className="h-3.5 w-3.5" />
              تنزيل المخطط
            </Button>
            <Button variant="ghost" size="sm" className="min-h-12" onClick={() => void clearLayout()} disabled={busy}>
              <LayoutGrid className="h-3.5 w-3.5" />
              ترتيب تلقائي
            </Button>
          </div>
        </div>
      </div>

      <div
        ref={canvasRef}
        className={`relative w-full overflow-hidden rounded-[var(--radius-lg)] border bg-[var(--color-surface)] ${
          compactPlan ? 'aspect-[5/2] sm:aspect-[10/3]' : 'aspect-[4/5] sm:aspect-[4/3]'
        } ${
          editing
            ? 'border-dashed border-[var(--color-primary)]'
            : 'border-[var(--color-border)]'
        }`}
      >
        {tables.map((t) => {
          const pos = posOf(t);
          if (!pos) return null;
          const row = rows.get(t.id);
          const state = row ? tableState(row) : 'free';
          const style = CHIP_STYLE[state];
          const sub = row ? chipSubline(row, state, now) : null;
          return (
            <button
              key={t.id}
              type="button"
              onPointerDown={editing ? (e) => onPointerDown(e, t) : undefined}
              onPointerMove={editing ? onPointerMove : undefined}
              onPointerUp={editing ? onPointerUp : undefined}
              onPointerCancel={editing ? onPointerUp : undefined}
              onKeyDown={(e) => onTileKeyDown(e, t)}
              onKeyUp={(e) => onTileKeyUp(e, t)}
              onClick={() => {
                if (editing || movedRef.current || !row) return;
                onOpen(row);
              }}
              className="absolute flex flex-col items-center justify-center gap-0.5 rounded-[var(--radius-md)] border-2 text-center transition-colors"
              style={{
                left: `${(pos.x / GRID) * 100}%`,
                top: `${(pos.y / GRID) * 100}%`,
                width: `${CHIP_W}%`,
                height: `max(${CHIP_H}%, 52px)`,
                transform: 'translate(-50%, -50%)',
                touchAction: editing ? 'none' : 'auto',
                cursor: editing
                  ? draggingId === t.id
                    ? 'grabbing'
                    : 'grab'
                  : 'pointer',
                borderColor: style.border,
                background: style.background,
              }}
            >
              {/* WCAG 2.5.3 (label in name): no aria-label — the accessible name is
                  the content, so the visible «01» + «4»/«1.500» stay in it. The
                  descriptive part is sr-only and read after the numbers. */}
              <span className="sr-only">
                طاولة {t.number} — {OCCUPANCY_LABEL[state]}
              </span>
              <span className="text-label font-bold" dir="ltr">
                {String(t.number).padStart(2, '0')}
              </span>
              {sub ? (
                state === 'free' ? (
                  // A bare «4» under the number reads as money on this screen
                  // (busy chips carry a total in the same slot), so capacity
                  // gets its own glyph.
                  <span className="flex items-center gap-0.5 text-caption text-[var(--color-text-secondary)]">
                    <Armchair className="h-3 w-3" aria-hidden="true" />
                    <span dir="ltr">{sub}</span>
                  </span>
                ) : (
                  <span className="text-caption font-semibold text-[var(--color-text-secondary)]" dir="ltr">
                    {sub}
                  </span>
                )
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-[var(--color-text-secondary)]">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-[var(--radius-xs)] border-2 border-[var(--color-success)] bg-[var(--color-success-tint)]" />
          متاحة
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-[var(--radius-xs)] border-2 border-[var(--color-primary)] bg-[var(--color-primary-tint)]" />
          مشغولة
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-[var(--radius-xs)] border-2 border-[var(--color-warn)] bg-[var(--color-warn-tint)]" />
          بانتظار الفاتورة
        </span>
      </div>
    </>
  );
}
