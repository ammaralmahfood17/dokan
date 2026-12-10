import type { Metadata } from 'next';
import { CounterClient } from './counter-client';

// Phase 9 — the counter link (Wave 3). No project context and no session: the token
// is the capability, and the RPC decides whether it is still alive.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'كاشير — ختم',
  robots: { index: false, follow: false },
};

export default async function CounterPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <CounterClient token={token} />;
}
