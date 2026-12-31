/**
 * GET /api/admin/backfill-subscriptions — retired.
 *
 * This address used to start a $25 a month subscription for every past
 * order that carried a monthly opt-in and had no subscription it could
 * recognise. Cart checkout has created the subscription itself for a
 * long time, and the tags this tool looked for are no longer written,
 * so one visit would have started a second monthly charge for every
 * Shirt + Stay buyer on record. It also wrote a kid onto a sponsorship
 * row from the admin side, which only a buyer's own claim may do.
 *
 * It now does nothing and says so. A missing subscription is fixed in
 * Stripe, one buyer at a time.
 */
import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json(
    {
      error:
        'This tool is retired. If a buyer has no $25 a month subscription, start one for that buyer in Stripe.',
    },
    { status: 410 }
  );
}

export const dynamic = 'force-dynamic';
