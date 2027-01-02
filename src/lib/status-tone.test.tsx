import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StatusBadge } from '@/components/ui/badge';
import { StatusChip } from '@/components/ui/status-chip';
import { ORDER_STATUS_TONE, TONE_SURFACE } from '@/lib/status-tone';
import type { OrderStatus } from '@/lib/types';

/**
 * One colour per status (critique 2027-01-02, F10). The badge, the table chip and the KDS bar
 * shared three different maps; this test fails the day any surface invents its own again.
 */
const STATUSES: OrderStatus[] = ['pending', 'preparing', 'ready', 'delivered', 'cancelled'];

describe('order status tones', () => {
  it('maps every status to a tone', () => {
    expect(Object.keys(ORDER_STATUS_TONE).sort()).toEqual([...STATUSES].sort());
  });

  it('the badge and the chip paint a status with the same tone classes', () => {
    for (const status of STATUSES) {
      const expected = TONE_SURFACE[ORDER_STATUS_TONE[status]];
      const badge = renderToStaticMarkup(<StatusBadge status={status} />);
      const chip = renderToStaticMarkup(<StatusChip status={status} />);
      expect(badge, `${status}: badge`).toContain(expected);
      expect(chip, `${status}: chip`).toContain(expected);
    }
  });
});
