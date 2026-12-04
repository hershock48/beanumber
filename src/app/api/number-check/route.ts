/**
 * POST /api/number-check — a holder reports the number on their shirt.
 *
 * Body: { t: number-check token, numbers: string, note?: string }
 *
 * Writes an audit_log row (table_name 'number_report', actor_id = the
 * holder's email) and emails Kevin what we had on file next to what
 * they reported. Changes no sponsorship: Kevin fixes the record by
 * hand. Five reports per email per day, so a forwarded link can't be
 * used to flood Kevin's inbox.
 */
import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { and, eq, gte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { auditLog } from '@/lib/db/schema';
import { verifyNumberCheckToken } from '@/lib/recovery-tokens';
import { buildChristmasRecipients, NUMBER_REPORT_TABLE } from '@/lib/christmas-holder-email';
import { sendEmail } from '@/lib/email';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function POST(request: NextRequest) {
  let body: { t?: unknown; numbers?: unknown; note?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }

  const verified = verifyNumberCheckToken(typeof body.t === 'string' ? body.t : null);
  if (!verified) {
    return NextResponse.json(
      { error: 'This link has expired. Email Kevin@beanumber.org with your number.' },
      { status: 401 }
    );
  }
  const numbers = typeof body.numbers === 'string' ? body.numbers.trim().slice(0, 120) : '';
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : '';
  if (!numbers) {
    return NextResponse.json({ error: 'Type the number on your shirt.' }, { status: 400 });
  }

  const email = verified.email;
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.tableName, NUMBER_REPORT_TABLE),
        sql`lower(${auditLog.actorId}) = ${email}`,
        gte(auditLog.occurredAt, since)
      )
    );
  if (count >= 5) {
    return NextResponse.json(
      { error: 'We already have your answer. Kevin will be in touch.' },
      { status: 429 }
    );
  }

  let onFile: string[] = [];
  try {
    const [me] = await buildChristmasRecipients(email);
    onFile = (me?.kids ?? [])
      .filter(k => k.holds)
      .map(k => (k.firstName ? `#${k.number} (${k.firstName})` : `#${k.number}`));
  } catch {
    onFile = [];
  }

  await db.insert(auditLog).values({
    tableName: NUMBER_REPORT_TABLE,
    recordId: randomUUID(),
    action: 'INSERT',
    changedFields: { email, onFile, reported: numbers, note },
    actorId: email,
    actorType: 'sponsor',
  });

  const result = await sendEmail({
    to: { email: 'Kevin@beanumber.org', name: 'Kevin' },
    subject: `Number check: ${email} says ${numbers}`,
    html: `<div style="font-family: Georgia, serif; line-height: 1.6; color: #333;">
      <p><strong>${esc(email)}</strong> answered the number check from the Christmas email.</p>
      <p>On file: <strong>${onFile.length ? esc(onFile.join(', ')) : 'nothing'}</strong><br>
      They say: <strong>${esc(numbers)}</strong></p>
      ${note ? `<p>Their note: ${esc(note)}</p>` : ''}
      <p style="color: #777; font-size: 14px;">Nothing was changed. Fix the record by hand, then let them know.</p>
    </div>`,
  });
  if (!result.success) {
    // The audit row has it either way; Kevin can find it there.
    console.error('[number-check] alert email failed', result.error);
  }

  return NextResponse.json({ ok: true });
}
