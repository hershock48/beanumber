/**
 * POST /api/number-check — a holder reports the number on their shirt.
 *
 * Body: { t: number-check token, numbers: string, note?: string }
 *
 * Writes an audit_log row (table_name 'number_report', actor_id = the
 * holder's email) and emails Kevin what we had on file next to what
 * they reported, with who holds each reported number now and a link to
 * /admin/numbers where he can release a wrong hold. Five reports per
 * email per day, so a forwarded link can't flood Kevin's inbox.
 *
 * The response tells the holder what they can do with each number
 * (see lib/number-status): a free number they claim themselves on the
 * kid page, through the same claim every shirt goes through. Nothing
 * here writes a sponsorship.
 */
import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { and, eq, gte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { auditLog } from '@/lib/db/schema';
import { verifyNumberCheckToken } from '@/lib/recovery-tokens';
import { buildChristmasRecipients, NUMBER_REPORT_TABLE } from '@/lib/christmas-holder-email';
import { sendEmail } from '@/lib/email';
import {
  lookupNumber,
  parseShirtNumbers,
  statusFor,
  type NumberLookup,
  type NumberStatus,
} from '@/lib/number-status';

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.beanumber.org').replace(/\/$/, '');

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function holdersLine(l: NumberLookup, reporter: string): string {
  const others = l.holds.filter(h => h.email !== reporter);
  const parts = others.map(
    h =>
      `${esc(h.email)} (${esc(h.status)}${h.monthlyAmount > 0 ? `, $${h.monthlyAmount}/mo` : ''}${
        h.blocksClaim ? '' : ', doesn&rsquo;t block a claim'
      })`
  );
  const buyers = l.orders
    .map(o => o.email)
    .filter((e): e is string => !!e && e !== reporter);
  if (buyers.length) parts.push(`bought by ${buyers.map(esc).join(', ')}`);
  return parts.length ? parts.join('; ') : 'nobody else';
}

const STATUS_FOR_KEVIN: Record<NumberStatus, string> = {
  yours: 'already theirs',
  free: 'free; we sent them to claim it on the kid page',
  taken: 'HELD BY SOMEONE ELSE; they can&rsquo;t claim it until you release it',
  no_kid: 'NO KID behind this number; needs a batch',
  unknown: 'COULDN&rsquo;T CHECK (database error); open it and check by hand',
};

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
  let onFileNumbers: number[] = [];
  try {
    const [me] = await buildChristmasRecipients(email);
    const held = (me?.kids ?? []).filter(k => k.holds);
    onFileNumbers = held.map(k => k.number);
    onFile = held.map(k => (k.firstName ? `#${k.number} (${k.firstName})` : `#${k.number}`));
  } catch {
    onFile = [];
  }

  // What each reported number means for them. A lookup failure never
  // blocks the report and never reads as "no kid": it comes back
  // 'unknown', Kevin gets the report, and he checks that number by hand.
  const parsed = parseShirtNumbers(numbers);
  const checked: Array<{ number: number; lookup: NumberLookup | null; status: NumberStatus }> = [];
  for (const n of parsed) {
    try {
      const lookup = await lookupNumber(n);
      checked.push({ number: n, lookup, status: statusFor(email, lookup) });
    } catch (err) {
      console.error('[number-check] lookup failed', n, err);
      checked.push({ number: n, lookup: null, status: 'unknown' });
    }
  }
  const results = checked.map(c => ({ number: c.number, status: c.status }));
  // Numbers we have for them that they didn't name: probably the wrong
  // ones. Those stay on file (and keep the kid from the person who has
  // the shirt) until Kevin releases them.
  const notNamed = parsed.length ? onFileNumbers.filter(n => !parsed.includes(n)) : [];

  await db.insert(auditLog).values({
    tableName: NUMBER_REPORT_TABLE,
    recordId: randomUUID(),
    action: 'INSERT',
    changedFields: { email, onFile, reported: numbers, note, results },
    actorId: email,
    actorType: 'sponsor',
  });

  const rows = checked
    .map(({ number: n, lookup: l, status }) => {
      const kid = l?.kidDisplayName ? ` (${esc(l.kidDisplayName)})` : '';
      const holders = l
        ? `<br><span style="color: #777;">Holds and orders: ${holdersLine(l, email)}.</span>`
        : '';
      return `<li style="margin-bottom: 8px;"><strong>#${n}${kid}</strong>: ${
        STATUS_FOR_KEVIN[status]
      }.${holders} <a href="${SITE_URL}/admin/numbers?n=${n}">Open #${n}</a></li>`;
    })
    .join('');
  const notNamedRows = notNamed
    .map(
      n =>
        `<li style="margin-bottom: 8px;"><strong>#${n}</strong>: on file for them, and they didn&rsquo;t name it. If it isn&rsquo;t theirs, release it so whoever has that shirt can claim it. <a href="${SITE_URL}/admin/numbers?n=${n}">Open #${n}</a></li>`
    )
    .join('');
  const needsKevin =
    notNamed.length > 0 ||
    results.some(r => r.status === 'taken' || r.status === 'no_kid' || r.status === 'unknown');

  const result = await sendEmail({
    to: { email: 'Kevin@beanumber.org', name: 'Kevin' },
    subject: `${needsKevin ? 'Needs you: ' : ''}Number check: ${email} says ${numbers}`,
    html: `<div style="font-family: Georgia, serif; line-height: 1.6; color: #333;">
      <p><strong>${esc(email)}</strong> answered the number check from the Christmas email.</p>
      <p>On file: <strong>${onFile.length ? esc(onFile.join(', ')) : 'nothing'}</strong><br>
      They say: <strong>${esc(numbers)}</strong></p>
      ${note ? `<p>Their note: ${esc(note)}</p>` : ''}
      ${rows ? `<ul style="padding-left: 18px;">${rows}</ul>` : '<p>We couldn&rsquo;t read a number in what they typed. Reply to them.</p>'}
      ${notNamedRows ? `<p><strong>Still on file for them:</strong></p><ul style="padding-left: 18px;">${notNamedRows}</ul>` : ''}
      <p style="color: #777; font-size: 14px;">A wrong number still on file for them can be released on its number page. Releasing never deletes anyone; it frees the number so the right person can claim it.</p>
    </div>`,
  });
  if (!result.success) {
    // The audit row has it either way; Kevin can find it on /admin/numbers.
    console.error('[number-check] alert email failed', result.error);
  }

  return NextResponse.json({ ok: true, results });
}
