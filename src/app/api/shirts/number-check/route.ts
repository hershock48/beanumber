/**
 * GET /api/shirts/number-check?n=318: can a buyer pick this number for
 * the back of their piece? For the cart's "Pick your number" box
 * (src/lib/custom-numbers.ts). Says only open, taken, or outside the
 * range: never who has a number or which kid it is. `session` is the
 * buyer's own earlier checkout, whose holds are theirs, not taken.
 *
 * 404 while CUSTOM_NUMBERS_ON is false.
 */

import { NextRequest, NextResponse } from 'next/server';
import { CUSTOM_NUMBERS_ON, customNumberMessage, formatShirtNumber, parseWantedNumber } from '@/lib/custom-numbers';
import { checkCustomNumber } from '@/lib/shirt-numbers';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  if (!CUSTOM_NUMBERS_ON) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const n = parseWantedNumber(request.nextUrl.searchParams.get('n'));
  if (n == null) {
    return NextResponse.json({ ok: false, message: 'Type a number, like 318.' }, { status: 400 });
  }

  try {
    const own = (request.nextUrl.searchParams.get('session') || '').slice(0, 200) || null;
    const check = await checkCustomNumber(n, own);
    if (!check) {
      return NextResponse.json({ ok: false, number: n, message: 'Picking a number is closed right now. Your piece gets the next number up.' });
    }
    return NextResponse.json({
      ok: check.verdict === 'ok',
      number: n,
      label: formatShirtNumber(n),
      message: customNumberMessage(n, check.verdict, check.lo, check.hi),
    });
  } catch (e) {
    console.error('[number-check] failed:', e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, number: n, message: 'We could not check that number. Try again in a minute.' }, { status: 500 });
  }
}
