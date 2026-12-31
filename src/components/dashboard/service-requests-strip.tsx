'use client';

// «طلب موظف / طلب فاتورة» strip — the customer's table requests, answered where
// the staff actually is. It lives on the kitchen board AND on the orders board:
// requests used to exist only on the kitchen screen, so an owner flipping through
// orders (the screen with «مبيعات اليوم») never saw one and the guest waited.
import { Bell, Check, Eye } from 'lucide-react';
import { serviceRequestAction } from '@/lib/service-request-action';
import type { ServiceRequestRow } from '@/components/dashboard/kitchen/use-kitchen-service-requests';

export function ServiceRequestsStrip({
  requests,
  onApprove,
  onResolve,
}: {
  requests: ServiceRequestRow[];
  onApprove: (id: string) => unknown;
  onResolve: (id: string) => unknown;
}) {
  if (requests.length === 0) return null;
  return (
    <section
      className="border-b border-[var(--color-border)] bg-[var(--color-primary-tint)] px-5 py-3"
      aria-label="طلبات الخدمة"
    >
      <div className="mb-2 flex items-center gap-2">
        <h2 className="flex items-center gap-1.5 text-label font-bold text-[var(--color-text)]">
          <Bell className="h-4 w-4" aria-hidden="true" />
          طلبات الخدمة
        </h2>
        <span className="rounded-full border border-[var(--color-primary)] px-2 py-0.5 text-caption font-bold tabular-nums text-[var(--color-primary)]">
          {requests.length}
        </span>
      </div>
      <ul className="flex gap-2.5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
        {requests.map((r) => (
          <li
            key={r.id}
            className="flex min-w-[220px] shrink-0 items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-primary)] bg-[var(--color-surface)] px-3.5 py-2.5"
          >
            <div className="min-w-0">
              <p className="text-label font-bold text-[var(--color-text)]">
                {r.type === 'waiter' ? 'طلب موظف' : 'طلب فاتورة'}
              </p>
              <p className="text-caption font-semibold text-[var(--color-text-secondary)]">
                طاولة{' '}
                <span dir="ltr" className="tabular-nums">
                  {String(r.tables?.number ?? '—').padStart(2, '0')}
                </span>
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {/* A bill is the customer's REQUEST: nothing reaches their screen until
                  a staff member accepts it here. «تم» used to sit next to
                  «قبول الفاتورة» as the FILLED button, so a tap on it resolved the
                  request with approved_at NULL — the guest was told «الفاتورة عند
                  الكاشير» and the bill never appeared. A bill therefore offers ONE
                  action at a time: accept, then (once accepted) «تم». */}
              {serviceRequestAction(r.type, r.approved_at) === 'accept' ? (
                <button
                  type="button"
                  onClick={() => void onApprove(r.id)}
                  className="min-h-12 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-4 text-caption font-bold text-white transition-colors hover:bg-[var(--color-primary-hover)]"
                >
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  قبول الفاتورة
                </button>
              ) : (
                <>
                  {r.type === 'bill' ? (
                    <span className="inline-flex min-h-12 items-center rounded-[var(--radius-md)] border border-[var(--color-primary)] px-3 text-caption font-bold text-[var(--color-primary)]">
                      مقبولة
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void onResolve(r.id)}
                    className="min-h-12 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-4 text-caption font-bold text-white transition-colors hover:bg-[var(--color-primary-hover)]"
                  >
                    <Check className="h-4 w-4" aria-hidden="true" />
                    تم
                  </button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
