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

// The address is public, so the body is held to what the shop sends: a
// small body, a product id shaped like ours, the random visitor id
// track.ts makes, and a plain page path. Free text has nowhere to land.
const MAX_BODY_CHARS = 1024;

const Body = z.object({
  event: z.enum(SHOP_EVENTS),
  productId: z
    .string()
    .regex(/^[a-z0-9-]{1,40}$/)
    .optional(),
  monthly: z.boolean().optional(),
  count: z.number().int().min(0).max(99).optional(),
  visitor: z
    .string()
    .regex(/^[a-z0-9]{0,40}$/)
    .optional(),
  path: z
    .string()
    .regex(/^\/[a-z0-9/-]{0,80}$/i)
    .optional(),
});

function readBody(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const BOT = /bot|crawl|spider|preview|headless|lighthouse/i;

const done = () => new NextResponse(null, { status: 204 });

export async function POST(req: NextRequest) {
  try {
    if (BOT.test(req.headers.get('user-agent') ?? '')) return done();
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY_CHARS) return done();
    const raw = await req.text();
    if (raw.length > MAX_BODY_CHARS) return done();
    const parsed = Body.safeParse(readBody(raw));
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
