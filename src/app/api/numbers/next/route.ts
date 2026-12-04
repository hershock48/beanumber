/**
 * GET /api/numbers/next: the number the next shirt gets, for the
 * "Next up" line on /shirts. Null until the number lock is on
 * (TEES_VIA_PRINTFUL), since in-house tees come off a pile in no order.
 */

import { NextResponse } from 'next/server';
import { NUMBER_LOCK_ON } from '@/lib/number-lock';
import { numberFrontier } from '@/lib/shirt-numbers';

export const dynamic = 'force-dynamic';

export async function GET() {
  let nextUp: number | null = null;
  if (NUMBER_LOCK_ON) {
    try {
      nextUp = (await numberFrontier())?.nextUp ?? null;
    } catch (e) {
      console.warn('[numbers/next] failed:', e instanceof Error ? e.message : e);
    }
  }
  return NextResponse.json({ nextUp }, { headers: { 'Cache-Control': 'no-store' } });
}
