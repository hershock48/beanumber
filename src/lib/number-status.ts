/**
 * Who holds a shirt number, and what someone who says it's theirs can
 * do about it. Shared by the number check (/number-check, from the
 * Christmas 2026 email) and the admin number page (/admin/numbers).
 *
 * Kevin, 2026-12-04: "the worst case is that someone gets the wrong
 * number, goes to change it and then can't." So every reported number
 * gets one of four answers, and the "taken" answer always comes with a
 * way out (Kevin can release a wrong hold from /admin/numbers).
 *
 *   yours    the reporter already holds it
 *   free     nobody holds it: the reporter claims it on the kid page,
 *            the same claim every shirt goes through
 *   taken    another email holds it; Kevin sorts out who has the shirt
 *   no_kid   no kid sits behind this number (past every batch)
 *
 * "taken" mirrors the claim path exactly (isNumberClaimedByOtherEmail:
 * an Active or Holder row under another email), so the screen never
 * promises a claim the claim path would refuse.
 */
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { auditLog, children, fulfillments, sponsorships } from '@/lib/db/schema';
import { CANONICAL_ROSTER_MAX } from '@/lib/roster-config';
import { legacyIdForShirtNumber, resolveShirtNumberForClaim } from '@/lib/claim-resolve';

import {
  isBanInbox,
  isReleasable,
  parseShirtNumbers,
  statusFor as statusForRule,
  type NumberHold,
  type NumberStatus,
} from '@/lib/number-status-rules';

export { isBanInbox, isReleasable, parseShirtNumbers };
export type { NumberHold, NumberStatus };

export interface NumberLookup {
  number: number;
  kidFirstName: string | null;
  kidDisplayName: string | null;
  /** Held back for the auction: every claim is refused. */
  reserved: boolean;
  /** Sponsorship rows that hold this number (Active, Holder, Cancelled). */
  holds: NumberHold[];
  /** Shirts sold with this number (fulfillments.order_number). */
  orders: Array<{ email: string | null; name: string | null; orderDate: string | null; design: string | null }>;
  /** The roster row's buyer email, numbers 1 to 53 only. */
  rosterBuyer: { email: string | null; name: string | null } | null;
}


/** Everything we know about who holds number `n`. Throws when the
 *  database can't be read, so a failure is never mistaken for "no kid". */
export async function lookupNumber(n: number): Promise<NumberLookup> {
  const resolved = await resolveShirtNumberForClaim(n);
  const cycleLegacy = n > CANONICAL_ROSTER_MAX ? legacyIdForShirtNumber(n) : null;
  const matches = [eq(sponsorships.claimedShirtNumber, n)];
  // Cycle numbers carry their per-number identity in child_id_legacy;
  // only claims write it, so it's a hold. Never for 1 to 53, where the
  // legacy id is the kid's own and co-sponsors carry it too.
  if (cycleLegacy) matches.push(eq(sponsorships.childIdLegacy, cycleLegacy));
  // Numbers 1 to 53: older Holder rows (email-only sign-in before the
  // claimed number was recorded) point at the kid with no number. The
  // email counts them as holding it, so Kevin has to see them here and
  // be able to release them. Holder only: co-sponsors are Active.
  if (!cycleLegacy && resolved) {
    matches.push(
      and(
        eq(sponsorships.status, 'Holder'),
        sql`${sponsorships.claimedShirtNumber} is null`,
        or(
          eq(sponsorships.childId, resolved.canonicalRow.id),
          eq(sponsorships.childIdLegacy, resolved.childIdLegacy)
        )
      )!
    );
  }

  const [holdRows, orderRows, rosterRows] = await Promise.all([
    db
      .select({
        id: sponsorships.id,
        email: sponsorships.sponsorEmail,
        name: sponsorships.sponsorName,
        status: sponsorships.status,
        monthly: sponsorships.monthlyAmount,
        createdAt: sponsorships.createdAt,
        claimed: sponsorships.claimedShirtNumber,
        childIdLegacy: sponsorships.childIdLegacy,
      })
      .from(sponsorships)
      .where(and(inArray(sponsorships.status, ['Active', 'Holder', 'Cancelled']), or(...matches))),
    db
      .select({
        email: fulfillments.buyerEmail,
        name: fulfillments.buyerName,
        orderDate: fulfillments.orderDate,
        design: fulfillments.design,
      })
      .from(fulfillments)
      .where(eq(fulfillments.orderNumber, n)),
    n <= CANONICAL_ROSTER_MAX
      ? db
          .select({ email: children.shirtBuyerEmail, name: children.shirtBuyerName })
          .from(children)
          .where(eq(children.shirtNumber, n))
          .limit(1)
      : Promise.resolve([] as Array<{ email: string | null; name: string | null }>),
  ]);

  return {
    number: n,
    kidFirstName: resolved?.firstName ?? null,
    kidDisplayName: resolved?.displayName ?? null,
    reserved: Boolean(resolved?.reservedForAuction),
    holds: holdRows
      .filter(r => r.email)
      .map(r => {
        const email = (r.email as string).trim().toLowerCase();
        const status = r.status || '';
        // Exactly what isNumberClaimedByOtherEmail counts.
        const carriesNumber = r.claimed === n || (!!cycleLegacy && r.childIdLegacy === cycleLegacy);
        return {
          sponsorshipId: r.id,
          email,
          name: r.name,
          status,
          monthlyAmount: Number(r.monthly || 0),
          createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : null,
          blocksClaim:
            (status === 'Active' || status === 'Holder') && carriesNumber && !isBanInbox(email),
        };
      }),
    orders: orderRows.map(r => ({
      email: r.email ? r.email.trim().toLowerCase() : null,
      name: r.name,
      orderDate: r.orderDate ? String(r.orderDate).slice(0, 10) : null,
      design: r.design,
    })),
    rosterBuyer:
      rosterRows[0] && (rosterRows[0].email || rosterRows[0].name)
        ? {
            email: rosterRows[0].email ? rosterRows[0].email.trim().toLowerCase() : null,
            name: rosterRows[0].name,
          }
        : null,
  };
}

/** What `email` can do about number `n`. */
export function statusFor(email: string, lookup: NumberLookup): NumberStatus {
  return statusForRule(
    email,
    { exists: !!(lookup.kidFirstName || lookup.kidDisplayName), reserved: lookup.reserved },
    lookup.holds
  );
}

/** Recent number-check reports, newest first, for the admin page. */
export async function recentNumberReports(limit = 40) {
  const rows = await db
    .select({
      at: auditLog.occurredAt,
      email: auditLog.actorId,
      fields: auditLog.changedFields,
    })
    .from(auditLog)
    .where(eq(auditLog.tableName, 'number_report'))
    .orderBy(sql`${auditLog.occurredAt} desc`)
    .limit(limit);
  return rows.map(r => {
    const f = (r.fields || {}) as { onFile?: string[]; reported?: string; note?: string };
    return {
      at: r.at ? new Date(r.at).toISOString() : null,
      email: r.email || '',
      onFile: Array.isArray(f.onFile) ? f.onFile : [],
      reported: f.reported || '',
      note: f.note || '',
    };
  });
}
