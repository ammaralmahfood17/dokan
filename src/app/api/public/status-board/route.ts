import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/ip';
import { shapeBoard, type BoardOrder } from '@/lib/status-board';
import { businessDateFor } from '@/lib/business-day';

// Phase 3 — the pickup board's feed. Public, read-only, numbers only.
//
// WHO CALLS IT: a TV/tablet on the wall polling every few seconds, and nothing else.
// So the response is tiny and shaped server-side (shapeBoard) — the board's rules
// (two sections, TTL, ordering) live in one pure function with its own tests, not in
// SQL and not in the client.
//
// PRIVACY: the select below is the whole surface. No name, phone, item or amount is
// ever read, so there is nothing for a bug in the UI to leak (spec 85 R-4.3).
//
// DAILY SCOPE: numbers restart every business day (spec 85 R-4.4), so the query pins
// the Bahrain business date. It reads `business_date`, not `created_at`: the shop's
// day boundary is the one the counter and the Z-report use.
export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url);
    const slug = url.searchParams.get('slug') ?? '';
    if (slug.length === 0 || slug.length > 100) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }

    const ip = getClientIp(request);
    // A screen polls ~15/min. 300 covers a wall of screens behind one shop NAT; the
    // per-slug key bounds a whole store even when the caller rotates IPs.
    const [ipLimit, slugLimit] = await Promise.all([
      rateLimit(`ip:${ip}`, { limit: 300, windowMs: 60 * 1000, keyPrefix: 'status-board-ip' }),
      rateLimit(slug, { limit: 900, windowMs: 60 * 1000, keyPrefix: 'status-board' }),
    ]);
    if (!ipLimit.allowed || !slugLimit.allowed) {
      const res = createRateLimitResponse((!ipLimit.allowed ? ipLimit : slugLimit).resetIn);
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    const admin = createAdminClient();
    const { data: project } = await admin
      .from('projects')
      .select('id, ready_ttl_minutes, is_active, is_accepting_orders, day_end_hour, subscription_expires_at')
      .eq('slug', slug)
      .maybeSingle();
    if (!project) return NextResponse.json({ error: 'غير موجود' }, { status: 404 });

    // Audit 2026-12-27 §10: the board compared a CALENDAR date against `business_date`, so a
    // shop with day_end_hour > 0 saw its numbers vanish at midnight while the kitchen was
    // still trading day N. Use the same shifted day the order RPC stamps.
    const today = businessDateFor(
      (project as { day_end_hour?: number }).day_end_hour ?? 0,
      new Date()
    );

    // A closed store, or one whose subscription lapsed, has no live queue to show. The
    // board is on a wall in public: leaving yesterday's numbers up while the shop is shut
    // invites a customer to wait for an order nobody is making (audit 2026-12-27 §10).
    const p = project as {
      ready_ttl_minutes?: number;
      is_active?: boolean;
      is_accepting_orders?: boolean;
      subscription_expires_at?: string | null;
    };
    const expired =
      p.subscription_expires_at != null && new Date(p.subscription_expires_at).getTime() < Date.now();
    if (p.is_active === false || p.is_accepting_orders === false || expired) {
      return NextResponse.json(shapeBoard([], p.ready_ttl_minutes ?? 15, Date.now()), {
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    const { data: rows, error } = await admin
      .from('orders')
      .select('order_number, status, ready_at, created_at')
      .eq('project_id', project.id)
      .eq('business_date', today)
      .in('status', ['pending', 'preparing', 'ready'])
      // Bounded: an unbounded read on a wall-screen endpoint is a free way to make the
      // database do work for anyone who learns the slug.
      .order('created_at', { ascending: true })
      .limit(200);
    if (error) return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });

    const ttl = (project as { ready_ttl_minutes?: number }).ready_ttl_minutes ?? 15;
    const board = shapeBoard((rows ?? []) as unknown as BoardOrder[], ttl, Date.now());

    // 3s at the edge, 10s of stale-while-revalidate. The wall screen polls every ~4s, so
    // nearly every poll after the first is answered by the CDN instead of a function:
    // that removes two rate-limit RPCs + two Postgres round-trips per poll (the function
    // runs in bom1, the database in Mumbai) and the CPU that went with them. A board that
    // is up to 3 seconds behind is invisible next to a 4s poll interval; errors above stay
    // `no-store`.
    return NextResponse.json(board, {
      headers: { 'Cache-Control': 'public, s-maxage=3, stale-while-revalidate=10' },
    });
  } catch {
    return NextResponse.json({ error: 'خطأ داخلي' }, { status: 500 });
  }
}
