import { describe, expect, it } from 'vitest';
import { serviceRequestAction } from './service-request-action';

describe('serviceRequestAction', () => {
  it('offers only «قبول الفاتورة» for a bill nobody accepted yet', () => {
    expect(serviceRequestAction('bill', null)).toBe('accept');
    expect(serviceRequestAction('bill', undefined)).toBe('accept');
  });

  it('offers «تم» for a bill that was accepted', () => {
    expect(serviceRequestAction('bill', '2026-12-30T16:00:00.000Z')).toBe('resolve');
  });

  it('offers «تم» for a waiter call, which has no approval step', () => {
    expect(serviceRequestAction('waiter', null)).toBe('resolve');
  });
});
