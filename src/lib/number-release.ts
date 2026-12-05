/**
 * Free a shirt number from one sponsorship row, so whoever really has
 * the shirt can claim it. Shared by Kevin's Release button
 * (/api/admin/numbers/release) and the holder's own "switch to the
 * right number" link (/api/sponsor/recover/confirm-claim).
 *
 * Deletes nothing. The row stays with no number and no kid: the same
 * state as a buyer who hasn't claimed yet, so that email's next claim
 * binds to it (lib/claim-number). The kid it pointed to goes into
 * previous_child_ids, and an audit_log row ('number_release') records
 * who held what, which also takes the number out of that person's
 * Christmas email.
 *
 * Callers check isReleasable first: a live $25/mo row is never
 * released here, since moving it changes who they sponsor.
 */
import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { auditLog, sponsorships } from '@/lib/db/schema';

export const NUMBER_RELEASE_TABLE = 'number_release';

export type ReleasedRow = typeof sponsorships.$inferSelect;

export async function releaseNumberHold(args: {
  sponsorshipId: string;
  number: number;
  email: string;
  status: string;
  actor: 'admin' | 'holder';
}): Promise<ReleasedRow | null> {
  const [row] = await db
    .select()
    .from(sponsorships)
    .where(eq(sponsorships.id, args.sponsorshipId))
    .limit(1);
  if (!row) return null;

  const previous = [row.previousChildIds, row.childIdLegacy]
    .filter((s): s is string => !!s && s.trim().length > 0)
    .join(',');

  await db
    .update(sponsorships)
    .set({
      claimedShirtNumber: null,
      childId: null,
      childIdLegacy: null,
      childDisplayName: null,
      childRevealedAt: null,
      previousChildIds: previous || null,
      lastReassignedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(sponsorships.id, args.sponsorshipId));

  await db.insert(auditLog).values({
    tableName: NUMBER_RELEASE_TABLE,
    recordId: randomUUID(),
    action: 'UPDATE',
    changedFields: {
      sponsorshipId: args.sponsorshipId,
      number: args.number,
      email: args.email.trim().toLowerCase(),
      status: args.status,
      by: args.actor,
      before: {
        claimedShirtNumber: row.claimedShirtNumber,
        childId: row.childId,
        childIdLegacy: row.childIdLegacy,
        childDisplayName: row.childDisplayName,
      },
    },
    actorId: args.actor === 'admin' ? 'admin' : args.email.trim().toLowerCase(),
    actorType: args.actor === 'admin' ? 'admin' : 'sponsor',
  });

  return row;
}

/** Put a released row back exactly as it was (used when the claim that
 *  was meant to replace it fails, so nobody ends up with nothing). */
export async function restoreReleasedRow(row: ReleasedRow): Promise<void> {
  await db
    .update(sponsorships)
    .set({
      claimedShirtNumber: row.claimedShirtNumber,
      childId: row.childId,
      childIdLegacy: row.childIdLegacy,
      childDisplayName: row.childDisplayName,
      childRevealedAt: row.childRevealedAt,
      previousChildIds: row.previousChildIds,
      lastReassignedAt: row.lastReassignedAt,
      updatedAt: new Date(),
    })
    .where(eq(sponsorships.id, row.id));
}
