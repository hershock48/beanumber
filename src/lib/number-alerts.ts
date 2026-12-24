/**
 * Emails to Kevin when someone with a shirt can't get their number by
 * themselves. Kevin, 2026-12-04: "the worst case is that someone gets
 * the wrong number, goes to change it and then can't." Before this,
 * a blocked claim only said "email Kevin" and left a log line; if the
 * person didn't write, nobody knew. Now Kevin hears about it with a
 * link to /admin/numbers?n=N, and the person is told he has.
 *
 * One alert per email and number per day (audit_log 'number_blocked'),
 * and at most five a day per email, so someone typing random numbers
 * can't flood Kevin's inbox.
 */
import { randomUUID } from 'crypto';
import { and, eq, gte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { auditLog } from '@/lib/db/schema';
import { sendEmail } from '@/lib/email';
import { lookupNumber } from '@/lib/number-status';
import { getDonorByEmail, getPurchasesForEmail, getViewerSponsorships } from '@/lib/db/queries';
import { describePerson, suggestBlockedClaim, type PersonFacts } from '@/lib/blocked-claim-facts';

export const NUMBER_BLOCKED_TABLE = 'number_blocked';
const KEVIN = { email: 'Kevin@beanumber.org', name: 'Kevin' };
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.beanumber.org').replace(/\/$/, '');

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** What we have on file for one email, for the blocked-claim alert. */
async function factsFor(email: string, n: number): Promise<PersonFacts> {
  const [purchases, donor, rows] = await Promise.all([
    getPurchasesForEmail(email),
    getDonorByEmail(email),
    getViewerSponsorships(email),
  ]);
  return {
    email,
    orders: purchases.length,
    orderedThisNumber: purchases.some(p => p.orderNumber === n),
    given: Number(donor?.totalLifetimeGiving || 0),
    monthly: rows.some(r => r.status === 'Active' && Number(r.monthlyAmount || 0) > 0),
  };
}

/**
 * `email` typed `n` and another email's hold refused the claim.
 * Returns true when Kevin has been told (now or earlier today), so the
 * page can say so; false when the alert couldn't go out.
 */
export async function alertKevinBlockedClaim(
  rawEmail: string,
  n: number,
  source: string
): Promise<boolean> {
  const email = rawEmail.trim().toLowerCase();
  try {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recent = await db
      .select({ fields: auditLog.changedFields })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tableName, NUMBER_BLOCKED_TABLE),
          sql`lower(${auditLog.actorId}) = ${email}`,
          gte(auditLog.occurredAt, since)
        )
      );
    if (recent.some(r => (r.fields as { number?: unknown } | null)?.number === n)) return true;
    if (recent.length >= 5) return false;

    let holders = '';
    let kid = '';
    let facts = '';
    try {
      const l = await lookupNumber(n);
      kid = l.kidDisplayName ? ` (${l.kidDisplayName})` : '';
      holders = l.holds
        .filter(h => h.blocksClaim)
        .map(
          h =>
            `${esc(h.email)} (${esc(h.status)}${h.monthlyAmount > 0 ? `, $${h.monthlyAmount}/mo` : ''}${
              h.createdAt ? `, since ${h.createdAt.slice(0, 10)}` : ''
            })`
        )
        .join('; ');
      const [claimant, ...held] = await Promise.all(
        [email, ...l.holds.filter(h => h.blocksClaim).map(h => h.email)].map(e => factsFor(e, n))
      );
      facts = `<p><strong>${esc(suggestBlockedClaim(claimant, held, n))}</strong></p>
        <ul>${[claimant, ...held]
          .map((p, i) => `<li>${esc(p.email)} (${i === 0 ? 'wants it' : 'holds it now'}): ${esc(describePerson(p, n))}</li>`)
          .join('')}</ul>`;
    } catch {
      holders = '';
    }

    const result = await sendEmail({
      to: KEVIN,
      subject: `Needs you: ${email} typed #${n}, and #${n} is taken`,
      html: `<div style="font-family: Georgia, serif; line-height: 1.6; color: #333;">
        <p><strong>${esc(email)}</strong> tried to claim <strong>#${n}${esc(kid)}</strong> and couldn&rsquo;t: it&rsquo;s held by ${
          holders || 'another email'
        }.</p>
        ${facts}
        <p>We told them you&rsquo;d email them.</p>
        <p><a href="${SITE_URL}/admin/numbers?n=${n}">Open #${n}</a></p>
      </div>`,
    });
    if (!result.success) {
      console.error('[number-alerts] blocked-claim alert failed', email, n, result.error);
      return false;
    }
    await db.insert(auditLog).values({
      tableName: NUMBER_BLOCKED_TABLE,
      recordId: randomUUID(),
      action: 'INSERT',
      changedFields: { email, number: n, source, holders },
      actorId: email,
      actorType: 'sponsor',
    });
    return true;
  } catch (err) {
    console.error('[number-alerts] blocked-claim alert error', email, n, err);
    return false;
  }
}

/** `email` said a number they pay $25/mo on was never theirs. That
 *  move changes who they sponsor, so it's Kevin's by hand. */
export async function alertKevinPayingSwitch(rawEmail: string, n: number): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  try {
    const result = await sendEmail({
      to: KEVIN,
      subject: `Needs you: ${email} says #${n} isn't theirs (they pay monthly on it)`,
      html: `<div style="font-family: Georgia, serif; line-height: 1.6; color: #333;">
        <p><strong>${esc(email)}</strong> tapped &ldquo;my shirt says a different number&rdquo; and claimed their real number. Their $25/mo sponsorship is still on <strong>#${n}</strong>, so we left it.</p>
        <p>Move their monthly sponsorship to the kid they now hold, or keep it where it is if they want both. Until then, #${n} stays held by them.</p>
        <p><a href="${SITE_URL}/admin/numbers?n=${n}">Open #${n}</a></p>
      </div>`,
    });
    if (!result.success) console.error('[number-alerts] paying-switch alert failed', email, n, result.error);
  } catch (err) {
    console.error('[number-alerts] paying-switch alert error', email, n, err);
  }
}
