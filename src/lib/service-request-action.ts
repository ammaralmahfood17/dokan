/**
 * Which action the kitchen board offers for a service request.
 *
 * «طلب الفاتورة» is a REQUEST the shop answers: the bill is not published until a
 * staff member accepts it (`approved_at`). So a bill that is not approved yet has
 * exactly ONE action — accept. Offering «تم» next to it (and filled, so it looked
 * like the main button) resolved the request with approved_at NULL: the guest was
 * told «الفاتورة عند الكاشير» and the bill never reached their screen (2026-12-30).
 *
 * A waiter call, and a bill already accepted, have one action too: «تم».
 */
export type ServiceRequestAction = 'accept' | 'resolve';

export function serviceRequestAction(
  kind: 'waiter' | 'bill',
  approvedAt: string | null | undefined
): ServiceRequestAction {
  return kind === 'bill' && !approvedAt ? 'accept' : 'resolve';
}
