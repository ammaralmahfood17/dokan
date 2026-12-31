import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/ip';

const TOKEN_RE = /^[a-f0-9]{64}$/;
const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * GET /api/public/loyalty-card — the read-only loyalty card behind the link a
 * cashier hands to a customer (PROD-05).
 *
 * The 32-byte token lives in the page URL; only its SHA-256 hash is stored
 * (customers.card_token_hash), so a leaked customers row is not a leaked card.
 * The route reads that hash, returns the balance and the last few entries —
 * never the phone, never a token, never a write. Earning and redeeming stay at
 * the till (loyalty_add_stamp / loyalty_redeem).
 */
export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url);
    const slug = url.searchParams.get('projectSlug') ?? '';
    const token = (url.searchParams.get('token') ?? '').toLowerCase();
    if (!slug || slug.length > 100 || !TOKEN_RE.test(token)) {
      return NextResponse.json({ error: 'البطاقة غير صالحة' }, { status: 400, headers: NO_STORE });
    }

    const ip = getClientIp(request);
    const [ipLimit, tokenLimit] = await Promise.all([
      rateLimit(`ip:${ip}`, { limit: 60, windowMs: 60_000, keyPrefix: 'public-loyalty-ip' }),
      rateLimit(token, { limit: 60, windowMs: 60_000, keyPrefix: 'public-loyalty-token' }),
    ]);
    if (!ipLimit.allowed || !tokenLimit.allowed) {
      const res = createRateLimitResponse((!ipLimit.allowed ? ipLimit : tokenLimit).resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status, headers: NO_STORE });
    }

    const admin = createAdminClient();
    const { data: project } = await admin
      .from('projects')
      .select('id')
      .eq('slug', slug)
      .maybeSingle();
    if (!project) {
      return NextResponse.json({ error: 'البطاقة غير صالحة أو ملغاة' }, { status: 404, headers: NO_STORE });
    }

    const hash = createHash('sha256').update(token).digest('hex');
    const { data: customer } = await admin
      .from('customers')
      .select('id, name')
      .eq('project_id', project.id)
      .eq('card_token_hash', hash)
      .maybeSingle();
    if (!customer) {
      return NextResponse.json({ error: 'البطاقة غير صالحة أو ملغاة' }, { status: 404, headers: NO_STORE });
    }

    // The balance is the sum of the WHOLE ledger: paginate every event, keep the
    // newest 10 for display. A single limited page (it used to be 100 rows) summed
    // into a short balance for any card with more history than that.
    const PAGE = 1000;
    const recent: { kind: 'earn' | 'redeem' | 'adjust'; stamps: number; created_at: string }[] = [];
    let balance = 0;
    for (let from = 0; ; from += PAGE) {
      const { data: page, error } = await admin
        .from('loyalty_events')
        .select('kind, stamps, created_at')
        .eq('customer_id', customer.id)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + PAGE - 1);
      if (error || !page || page.length === 0) break;
      for (const r of page) {
        const stamps = Number(r.stamps ?? 0);
        balance += stamps;
        if (recent.length < 10) {
          recent.push({
            kind: r.kind as 'earn' | 'redeem' | 'adjust',
            stamps,
            created_at: r.created_at as string,
          });
        }
      }
      if (page.length < PAGE) break;
    }

    return NextResponse.json(
      {
        name: customer.name ?? null,
        balance,
        recent,
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    console.error('[loyalty-card] failed', err);
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500, headers: NO_STORE });
  }
}
