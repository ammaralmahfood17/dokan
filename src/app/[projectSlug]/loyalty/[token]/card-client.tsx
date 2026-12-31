'use client';

import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { DokanCredit } from '@/components/brand/dokan-credit';
import { LOYALTY_TARGET, rewardProgress } from '@/lib/loyalty';

type CardPayload = {
  name: string | null;
  balance: number;
  recent: { kind: 'earn' | 'redeem' | 'adjust'; stamps: number; created_at: string }[];
};

const KIND_LABEL: Record<CardPayload['recent'][number]['kind'], string> = {
  earn: 'ختم',
  redeem: 'استبدال مكافأة',
  adjust: 'تعديل',
};

/**
 * The customer's card (PROD-05). Read-only by construction: there is no button here
 * that changes anything — a stamp or a reward is given at the counter.
 */
export function LoyaltyCardClient({
  projectSlug,
  token,
  storeName,
}: {
  projectSlug: string;
  token: string;
  storeName: string;
}) {
  const [card, setCard] = useState<CardPayload | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch(
          `/api/public/loyalty-card?projectSlug=${encodeURIComponent(projectSlug)}&token=${encodeURIComponent(token)}`
        );
        if (!res.ok) {
          if (alive) setFailed(true);
          return;
        }
        const data = (await res.json()) as CardPayload;
        if (alive) setCard(data);
      } catch {
        if (alive) setFailed(true);
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, [projectSlug, token]);

  const progress = card ? rewardProgress(card.balance) : null;

  return (
    <main className="mx-auto min-h-dvh w-full max-w-md px-4 py-8">
      <p className="text-caption font-semibold text-[var(--color-text-secondary)]">{storeName}</p>
      <h1 className="mt-1 text-h1 font-bold text-[var(--color-text)]">بطاقة الولاء</h1>

      {failed ? (
        <p
          role="alert"
          className="mt-6 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-small text-[var(--color-text-secondary)]"
        >
          البطاقة غير صالحة أو ملغاة — اطلب رابطًا جديدًا من الكاشير.
        </p>
      ) : !card || !progress ? (
        <p role="status" aria-live="polite" className="mt-6 text-small text-[var(--color-text-secondary)]">
          نحمّل بطاقتك…
        </p>
      ) : (
        <>
          {card.name ? (
            <p className="mt-3 text-h3 font-bold text-[var(--color-text)]">{card.name}</p>
          ) : null}

          <section
            aria-label="أختام البطاقة"
            className="mt-4 rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
          >
            <p className="text-small font-semibold text-[var(--color-text)]">
              {progress.ready
                ? `المكافأة جاهزة — ${LOYALTY_TARGET} أختام`
                : `باقي ${progress.remaining} ختم للمكافأة`}
            </p>
            <div className="mt-3 grid grid-cols-5 justify-items-center gap-3" aria-hidden="true">
              {Array.from({ length: LOYALTY_TARGET }, (_, i) => (
                <span
                  key={i}
                  className={`flex h-12 w-12 items-center justify-center rounded-full border text-caption font-bold ${
                    i < progress.filled
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white'
                      : 'border-[var(--color-border-strong)] text-[var(--color-text-tertiary)]'
                  }`}
                >
                  {i < progress.filled ? <Check className="h-4 w-4" /> : i + 1}
                </span>
              ))}
            </div>
            <p className="mt-3 text-small text-[var(--color-text-secondary)]" role="status" aria-live="polite">
              رصيدك: <span dir="ltr">{card.balance}</span> ختم
            </p>
          </section>

          {card.recent.length > 0 ? (
            <section aria-label="آخر العمليات" className="mt-4">
              <h2 className="mb-2 text-label font-bold text-[var(--color-text)]">آخر العمليات</h2>
              <ul className="list-none divide-y divide-[var(--color-border)] p-0">
                {card.recent.map((e, index) => (
                  <li key={`${e.created_at}-${index}`} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="text-small font-semibold text-[var(--color-text)]">{KIND_LABEL[e.kind] ?? e.kind}</p>
                      <p className="text-caption text-[var(--color-text-tertiary)]">
                        {new Date(e.created_at).toLocaleString('en-GB', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                          timeZone: 'Asia/Bahrain',
                        })}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 font-mono text-label font-bold tabular-nums ${
                        e.stamps > 0 ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'
                      }`}
                      dir="ltr"
                    >
                      {e.stamps > 0 ? `+${e.stamps}` : e.stamps}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <p className="mt-6 rounded-[var(--radius-md)] bg-[var(--color-primary-tint)] px-3 py-2 text-caption text-[var(--color-text-secondary)]">
            هذه البطاقة للعرض فقط — الختم واستبدال المكافأة عند الكاشير.
          </p>
        </>
      )}

      <div className="mt-auto pt-10">
        <DokanCredit />
      </div>
    </main>
  );
}
