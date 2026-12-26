/**
 * Bind-or-create for a web claim: the write half of "this email now
 * owns this number." Shared by the send-link claim path and the
 * confirm-claim callback so the two can never drift.
 *
 * Order of operations (unchanged from the send-link route this was
 * lifted out of on 2026-10-28):
 *
 *   1. BIND. Checkout creates cart+monthly / Shirt + Stay sponsorships
 *      with a blank child link (core_model.md §0: the buyer claims,
 *      nobody matches). If this email has one of those rows, THIS
 *      claim is the moment it gets its kid. Binding keeps status,
 *      monthly amount, and the Stripe sub on one row. Creating a
 *      Holder row here instead is how paying sponsors were ending
 *      up rendered as $0 Holders on their own kid.
 *   2. CREATE. No childless row: mint a Holder row for the number.
 *
 * A bind failure (row raced away, concurrent claim, DB error) logs
 * and falls through to create: a duplicate row is recoverable by
 * hand; a user with no way in is not. A create failure throws; the
 * caller decides what the user sees.
 *
 * One childless row is never bound: a Stay that already pays for a
 * number this person holds (src/lib/stay-for-number.ts). Claims made
 * before the bind existed left such a Stay with no kid on it, and the
 * pages read it as the monthly for that older number. Binding it to
 * the NEW number would move one $25 a month to a different kid as a
 * side effect of claiming a second shirt. That claim gets a Holder
 * row like any other shirt with no Stay.
 *
 * Callers are responsible for the checks BEFORE this runs: the number
 * is not already held by this email (that is sign-in, not a claim),
 * it is not claimed by another email, and the second-claim guard
 * (src/lib/claim-guard.ts) has either passed or been confirmed from
 * the inbox.
 */
import type { ClaimIdentity } from '@/lib/claim-resolve';
import { findChildlessSponsorshipForEmail } from '@/lib/db/queries';
import { getOwnRowsAcross } from '@/lib/stay-for-kid';
import { stayIsSpokenFor } from '@/lib/stay-for-number';
import { bindSponsorshipToChild, createSponsorship } from '@/lib/db/mutations';
import { generateUniqueSponsorCode } from '@/lib/sponsor-codes';

export interface ClaimWriteResult {
  sponsorCode: string;
  via: 'bind' | 'create';
}

/**
 * True when this childless row is a Stay that already pays for a
 * number these emails hold, so a claim of another number leaves it
 * alone. A failed look answers false: the bind goes ahead as before.
 */
export async function stayAlreadyPaysForAHeldNumber(
  emails: string | string[],
  sponsorshipId: string,
  logPrefix = '[Recovery]'
): Promise<boolean> {
  try {
    return stayIsSpokenFor(await getOwnRowsAcross(emails), sponsorshipId);
  } catch (err) {
    console.warn(`${logPrefix} Stay look before bind failed, binding as before:`, err);
    return false;
  }
}

/**
 * The emails of the person making this claim. The app links a sign-in
 * email to the purchase email its owner proved they hold
 * (mobile_users), and the number can sit under one while the Stay sits
 * under the other. Read for the Stay look only: the bind and the
 * Holder row are still written under the claim email. A failed read
 * answers with the claim email alone.
 */
export async function emailsOfSamePerson(email: string): Promise<string[]> {
  const own = (email || '').trim().toLowerCase();
  const out = own ? [own] : [];
  if (!own) return out;
  try {
    const { db } = await import('@/lib/db/client');
    const { mobileUsers } = await import('@/lib/db/schema');
    const { or, sql } = await import('drizzle-orm');
    const rows = await db
      .select({ email: mobileUsers.email, linked: mobileUsers.linkedSponsorEmail })
      .from(mobileUsers)
      .where(
        or(
          sql`lower(${mobileUsers.email}) = ${own}`,
          sql`lower(${mobileUsers.linkedSponsorEmail}) = ${own}`
        )
      );
    for (const row of rows) {
      for (const value of [row.email, row.linked]) {
        const other = (value || '').trim().toLowerCase();
        if (other && !out.includes(other)) out.push(other);
      }
    }
  } catch {
    // The claim email alone, which is what the claim read before.
  }
  return out;
}

export async function bindOrCreateHolderClaim(
  email: string,
  identity: ClaimIdentity,
  logPrefix = '[Recovery]'
): Promise<ClaimWriteResult> {
  const shirtNumber = identity.shirtNumber;

  // 1. BIND PATH.
  try {
    const found = await findChildlessSponsorshipForEmail(email);
    const childless =
      found &&
      (await stayAlreadyPaysForAHeldNumber(await emailsOfSamePerson(email), found.id, logPrefix))
        ? null
        : found;
    if (found && !childless) {
      console.log(
        `${logPrefix} Left Stay`,
        found.sponsorCode,
        `where it is: it already pays for a number ${email} holds. #${shirtNumber} gets a Holder row.`
      );
    }
    if (childless) {
      const bound = await bindSponsorshipToChild({
        sponsorshipId: childless.id,
        childId: identity.childUuid,
        childIdLegacy: identity.childIdLegacy,
        childDisplayName: identity.displayName,
        claimedShirtNumber: shirtNumber,
        actorType: 'sponsor',
      });
      console.log(
        `${logPrefix} Bound childless ${childless.status} sponsorship`,
        bound.sponsorCode,
        `to #${shirtNumber} for`,
        email
      );
      return { sponsorCode: bound.sponsorCode, via: 'bind' };
    }
  } catch (err) {
    console.error(
      `${logPrefix} Childless-bind failed for ${email} on #${shirtNumber}, falling back to Holder create:`,
      err
    );
  }

  // 2. CREATE PATH.
  const created = await createSponsorship({
    sponsorCode: await generateUniqueSponsorCode(),
    sponsorEmail: email,
    childId: identity.childUuid,
    childIdLegacy: identity.childIdLegacy,
    childDisplayName: identity.displayName,
    monthlyAmount: 0,
    status: 'Holder',
    sponsorshipStartDate: new Date().toISOString().slice(0, 10),
    claimedShirtNumber: shirtNumber,
    actorType: 'sponsor',
  });
  // The legacy Airtable Holder row set AuthStatus=Active so the
  // deprecated email+code verify path still recognized it. The
  // createSponsorship helper doesn't take authStatus directly; patch
  // it in a follow-up. Non-fatal on failure: the magic-link sign-in
  // path doesn't check authStatus.
  try {
    const { db } = await import('@/lib/db/client');
    const { sponsorships } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    await db
      .update(sponsorships)
      .set({ authStatus: 'Active', updatedAt: new Date() })
      .where(eq(sponsorships.id, created.id));
  } catch (patchErr) {
    console.warn(
      `${logPrefix} Holder authStatus patch failed (non-fatal):`,
      patchErr
    );
  }
  console.log(
    `${logPrefix} Created Holder sponsorship:`,
    created.sponsorCode,
    'for',
    email
  );
  return { sponsorCode: created.sponsorCode, via: 'create' };
}
