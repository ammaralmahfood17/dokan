'use client';

import { useEffect, useRef, useState } from 'react';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';

/**
 * Realtime, done in one place.
 *
 * Why this exists (measured, not assumed): the three subscription sites each opened a channel on
 * mount and never attached the session to the Realtime socket. With cookie-based SSR auth the
 * token reaches the socket asynchronously - often after the channel has already been created - so
 * the subscription was authorized as `anon`, RLS matched no rows, and **no event ever arrived**
 * while the channel still reported SUBSCRIBED. Measured on the kitchen board: a new order took
 * **27,295 ms** to appear, i.e. the 30-second fallback poll, not realtime. A fresh client that
 * signs in before subscribing receives the same event in **137-365 ms**.
 *
 * So the order is: resolve the session, push the token with `realtime.setAuth`, and only then open
 * the channel. A rotated token is pushed too, and the subscription is rebuilt - an existing
 * `postgres_changes` subscription is not re-authorized in place.
 *
 * Handlers are read through a ref, so a re-render does not tear the socket down: only `topic` and
 * `enabled` are the channel's identity.
 */
export type PgBinding = {
  table: string;
  event?: '*' | 'INSERT' | 'UPDATE' | 'DELETE';
  /** M9: a postgres_changes filter, e.g. `project_id=eq.<id>`. Only for tables that HAVE the
   *  column — order_items does not, and a filter on a missing column silently kills the events. */
  filter?: string;
  handler: (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => void;
};

export type RealtimeStatus = 'connecting' | 'live' | 'error';

export function usePostgresSubscription(
  topic: string,
  bindings: PgBinding[],
  enabled = true,
  /**
   * Called when the socket comes back after a gap (error, retry, token rebuild). Events that
   * happened while it was down are gone for good — postgres_changes has no replay — so the page
   * has to re-read. Silent resubscribe was the remaining half of the "realtime is fine" illusion
   * (audit 2026-12-27): the channel said SUBSCRIBED and the screen still showed the state from
   * before the disconnect.
   */
  onResumed?: () => void
): RealtimeStatus {
  const [status, setStatus] = useState<RealtimeStatus>('connecting');
  const onResumedRef = useRef(onResumed);
  const wasInterruptedRef = useRef(false);
  useEffect(() => {
    onResumedRef.current = onResumed;
  }, [onResumed]);
  const bindingsRef = useRef(bindings);
  // A ref may not be written during render (react-hooks/refs); the latest handlers go in an effect,
  // which also keeps a burst of re-renders from tearing the socket down.
  useEffect(() => {
    bindingsRef.current = bindings;
  }, [bindings]);

  useEffect(() => {
    if (!enabled) return;
    const supabase = createClient();
    let cancelled = false;
    let attempt = 0;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let unsubscribeAuth: (() => void) | null = null;

    const open = () => {
      if (cancelled) return;
      const ch = supabase.channel(topic);
      for (const b of bindingsRef.current) {
        ch.on(
          'postgres_changes',
          {
            event: b.event ?? '*',
            schema: 'public',
            table: b.table,
            ...(b.filter ? { filter: b.filter } : {}),
          },
          (payload) => {
            const b2 = bindingsRef.current.find(
              (x) => x.table === b.table && (x.event ?? '*') === (b.event ?? '*')
            );
            b2?.handler(payload as never);
          }
        );
      }
      channel = ch;
      ch.subscribe((s) => {
        // C4 (audit 2026-11-30): `ch !== channel` is the whole guard. The old check looked at
        // `cancelled` only, so a channel THIS hook deliberately replaced (token refresh, retry)
        // still fired its own 'CLOSED' into this callback, marked the fresh channel as errored
        // and scheduled a retry that tore it down — an endless reconnect loop every hour (JWT
        // refresh) or after any blip.
        if (cancelled || ch !== channel) return;
        if (s === 'SUBSCRIBED') {
          attempt = 0;
          setStatus('live');
          if (wasInterruptedRef.current) {
            wasInterruptedRef.current = false;
            onResumedRef.current?.();
          }
          return;
        }
        if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' || s === 'CLOSED') {
          setStatus('error');
          wasInterruptedRef.current = true;
          attempt += 1;
          const delay = Math.min(1000 * 2 ** attempt, 30_000);
          // One timer, always: a second error before the first fired used to leave the older
          // timer running alongside the new one.
          if (retryTimer) clearTimeout(retryTimer);
          retryTimer = setTimeout(() => {
            if (cancelled) return;
            const stale = channel;
            channel = null;
            if (stale) void supabase.removeChannel(stale);
            open();
          }, delay);
        }
      });
    };

    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      // THE FIX: the token must be on the socket before the channel exists.
      if (data.session?.access_token) supabase.realtime.setAuth(data.session.access_token);
      open();

      const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
        if (!session?.access_token) return;
        supabase.realtime.setAuth(session.access_token);
        if (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') {
          wasInterruptedRef.current = true;
          const stale = channel;
          channel = null;
          if (stale) void supabase.removeChannel(stale);
          open();
        }
      });
      unsubscribeAuth = () => authSub.subscription.unsubscribe();
    })();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      unsubscribeAuth?.();
      if (channel) void supabase.removeChannel(channel);
    };
  }, [topic, enabled]);

  return status;
}
