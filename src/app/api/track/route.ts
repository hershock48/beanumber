/**
 * POST /api/track: one shop step, counted (src/lib/track.ts sends it).
 *
 * Body: { event, productId?, monthly?, count?, visitor?, path? }
 *
 * Writes one row to shop_events (drizzle/0024_shop_events.sql) and
 * always answers 204: a count that fails, or a table that is not there
 * yet, must never slow or break a sale. No personal data is taken, and
 * nothing here reads the session or the IP.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db/client';
import { shopEvents } from '@/lib/db/schema';
import { SHOP_EVENTS } from '@/lib/track';

export const dynamic = 'force-dynamic';

const Body = z.object({
  event: z.enum(SHOP_EVENTS),
  productId: z.string().max(40).optional(),
  monthly: z.boolean().optional(),
  count: z.number().int().min(0).max(99).optional(),
  visitor: z.string().max(40).optional(),
  path: z.string().max(120).optional(),
});

const BOT = /bot|crawl|spider|preview|headless|lighthouse/i;

const done = () => new NextResponse(null, { status: 204 });

export async function POST(req: NextRequest) {
  try {
    if (BOT.test(req.headers.get('user-agent') ?? '')) return done();
    const parsed = Body.safeParse(await req.json());
    if (!parsed.success) return done();
    const { event, productId, monthly, count, visitor, path } = parsed.data;
    await db.insert(shopEvents).values({
      event,
      productId: productId ?? null,
      monthly: monthly ?? null,
      count: count ?? null,
      visitor: visitor || null,
      path: path ?? null,
    });
  } catch (err) {
    // Usually the table not being there yet. One line, no stack: this
    // would otherwise fill the log on every page view.
    console.warn('[track] not counted:', err instanceof Error ? err.message.slice(0, 120) : 'unknown error');
  }
  return done();
}
