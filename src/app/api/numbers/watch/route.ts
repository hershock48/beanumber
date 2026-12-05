/**
 * POST /api/numbers/watch { email, number }: "Tell me when we get
 * there", from the locked page of a number the shirts have not
 * reached. One email goes out when it is the next one up.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getNumberLock } from '@/lib/number-lock';
import { addWatch } from '@/lib/number-watch';

const schema = z.object({
  email: z.string().trim().email().max(254),
  number: z.number().int().positive().max(1_000_000),
});

export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Enter a valid email.' }, { status: 400 });
  }
  const { email, number } = parsed.data;

  // Only a number that is still locked can be watched.
  const lock = await getNumberLock(number);
  if (lock.state !== 'ahead' && lock.state !== 'next') {
    return NextResponse.json({ error: 'That number is already out.' }, { status: 409 });
  }

  try {
    const saved = await addWatch(email, number);
    if (!saved) return NextResponse.json({ error: 'Not open yet. Try again soon.' }, { status: 503 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[numbers/watch] failed:', e);
    return NextResponse.json({ error: 'Something went wrong. Try again.' }, { status: 500 });
  }
}
