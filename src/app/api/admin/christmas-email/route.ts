/**
 * Admin: Christmas 2026 holder email.
 *
 * POST /api/admin/christmas-email
 * Body: { mode: 'dry' | 'test' | 'send', wave: 'first' | 'reminder' | 'last', testTo?: string }
 *
 *   dry   counts and the list of who would get it, sends nothing
 *   test  one copy of each kind of email to testTo (default Kevin),
 *         links that sign no one in
 *   send  the real thing, once per person per wave. Stops after about
 *         four minutes; call it again and it picks up where it left off.
 *         Skips anyone who clicked unsubscribe (lib/unsubscribes).
 *   preview  { email } one person's email exactly as it would go out,
 *         returned as { rendered: { subject, html, kids } }, sends nothing
 *
 * See src/lib/christmas-holder-email.ts.
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdminAuth } from '@/lib/auth';
import {
  CHRISTMAS_WAVES,
  sendChristmasHolderEmails,
  type ChristmasWave,
} from '@/lib/christmas-holder-email';

export const maxDuration = 300;

export async function POST(request: NextRequest) {
  try {
    requireAdminAuth(request);
  } catch {
    return NextResponse.json({ error: 'Admin authentication required' }, { status: 401 });
  }

  let body: { mode?: unknown; wave?: unknown; testTo?: unknown; email?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
  const mode = body.mode;
  const wave = body.wave;
  if (mode !== 'dry' && mode !== 'test' && mode !== 'send' && mode !== 'preview') {
    return NextResponse.json({ error: 'mode must be dry, test, send or preview' }, { status: 400 });
  }
  if (mode === 'preview' && typeof body.email !== 'string') {
    return NextResponse.json({ error: 'preview needs an email' }, { status: 400 });
  }
  if (typeof wave !== 'string' || !CHRISTMAS_WAVES.includes(wave as ChristmasWave)) {
    return NextResponse.json({ error: 'wave must be first, reminder or last' }, { status: 400 });
  }

  try {
    const result = await sendChristmasHolderEmails({
      mode,
      wave: wave as ChristmasWave,
      testTo: typeof body.testTo === 'string' ? body.testTo : undefined,
      previewEmail: typeof body.email === 'string' ? body.email : undefined,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
