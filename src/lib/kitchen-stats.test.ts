import { describe, expect, it } from 'vitest';
import { summarizePrep } from './kitchen-stats';

const t = (id: string, fired: string, served: string | null) => ({
  id,
  fired_at: fired,
  served_at: served,
});

describe('summarizePrep', () => {
  it('has nothing to say with no tickets — not a zero average', () => {
    const s = summarizePrep([], []);
    expect(s).toEqual({ tickets: 0, avg: null, p90: null, slowest: null });
  });

  it('averages whole tickets, ignoring a served row with no served_at', () => {
    const s = summarizePrep(
      [
        t('a', '2026-12-10T06:00:00Z', '2026-12-10T06:10:00Z'), // 10
        t('b', '2026-12-10T06:00:00Z', '2026-12-10T06:20:00Z'), // 20
        t('c', '2026-12-10T06:00:00Z', null), // broken row, not a 0-minute ticket
      ],
      []
    );
    expect(s.tickets).toBe(2);
    expect(s.avg).toBe(15);
  });

  it('p90 is a real ticket, not an interpolation', () => {
    const tickets = Array.from({ length: 10 }, (_, i) =>
      t(`t${i}`, '2026-12-10T06:00:00Z', `2026-12-10T06:${String(i + 1).padStart(2, '0')}:00Z`)
    );
    const s = summarizePrep(tickets, []);
    // durations 1..10 → nearest-rank p90 is the 10th (index 9)
    expect(s.p90).toBe(10);
  });

  it('ranks the slowest dish by its own average, and needs two orders to rank', () => {
    const s = summarizePrep(
      [t('a', '2026-12-10T06:00:00Z', '2026-12-10T06:30:00Z'), t('b', '2026-12-10T07:00:00Z', '2026-12-10T07:20:00Z')],
      [
        { name: 'مشوي', done_at: '2026-12-10T06:25:00Z', ticket_id: 'a' },
        { name: 'مشوي', done_at: '2026-12-10T07:18:00Z', ticket_id: 'b' },
        { name: 'شاي', done_at: '2026-12-10T06:02:00Z', ticket_id: 'a' },
        { name: 'شاي', done_at: '2026-12-10T07:01:00Z', ticket_id: 'b' },
        { name: 'كنافة', done_at: '2026-12-10T06:29:00Z', ticket_id: 'a' }, // ordered once
      ]
    );
    expect(s.slowest?.name).toBe('مشوي');
    expect(s.slowest?.n).toBe(2);
    expect(Math.round(s.slowest!.avg)).toBe(22); // (25 + 18) / 2
  });

  it('drops a line finished before its ticket was fired', () => {
    const s = summarizePrep(
      [t('a', '2026-12-10T06:10:00Z', '2026-12-10T06:20:00Z')],
      [
        { name: 'مشوي', done_at: '2026-12-10T06:05:00Z', ticket_id: 'a' },
        { name: 'مشوي', done_at: '2026-12-10T06:25:00Z', ticket_id: 'a' },
      ]
    );
    // one valid sample: not enough to rank, and the negative one never drags it down
    expect(s.slowest).toBeNull();
  });
});
