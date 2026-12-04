/**
 * Confirm a claim from the inbox. Since 2026-12-04 EVERY claim from
 * the site lands here, not only second claims: send-link writes
 * nothing, so a typo'd email can never lock up someone's number. A
 * "switch" link (token field `s`) also releases the number this email
 * said was never theirs.
 *
 * (Original note, second claims:)
 *
 * send-link holds off minting when an email that already holds a
 * number types a different one with no purchase trail behind it (see
 * src/lib/claim-guard.ts). The confirmation email carries a signed
 * claim token on its "Yes, claim #N" button; that button lands here.
 * The tap from the inbox is the proof that the real owner of the
 * email, shirt in hand, meant the number they typed.
 *
 * Same checks as the send-link claim path, re-run at tap time because
 * up to 24 hours may have passed:
 *
 *   1. Verify the token (signature, kind, expiry).
 *   2. Resolve the number (canonical row <= 53, Batches cycle math
 *      54+); reserved numbers and unknown numbers bounce to /signin.
 *   3. Already theirs (claimed in the meantime, say from the app)?
 *      Sign them in, write nothing.
 *   4. Claimed by someone else in the meantime? Bounce to /signin
 *      with error=number_claimed, write nothing.
 *   5. Otherwise bind a childless checkout row or mint a Holder row
 *      (src/lib/claim-number.ts), same write as send-link.
 *
 * Then hand off to the recovery callback with a fresh recovery token
 * so the cookie, drip re-stage, and landing redirect live in one
 * place. Every outcome is logged with the ATTENTION tag so the
 * guard's warn line in send-link has a matching answer in the logs.
 */
import { NextRequest, NextResponse } from 'next/server';
import { makeRecoveryToken, verifyClaimConfirmToken } from '@/lib/recovery-tokens';
import {
  findSponsorshipForEmailAndChild,
  findSponsorshipForEmailAndClaimedNumber,
  isNumberClaimedByOtherEmail,
} from '@/lib/db/queries';
import { resolveShirtNumberForClaim } from '@/lib/claim-resolve';
import { bindOrCreateHolderClaim } from '@/lib/claim-number';
import { isReleasable, lookupNumber } from '@/lib/number-status';
import {
  releaseNumberHold,
  restoreReleasedRow,
  type ReleasedRow,
} from '@/lib/number-release';
import { alertKevinBlockedClaim, alertKevinPayingSwitch } from '@/lib/number-alerts';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.beanumber.org';
const LOG = '[Recovery:confirm-claim]';

/**
 * Release the number this email says was never theirs: every row of
 * theirs on it, matched the way /admin/numbers matches (lookupNumber),
 * so no second row keeps blocking the real holder. Rows paying $25/mo
 * are left alone: moving one changes who they sponsor, so Kevin does
 * that by hand (he's alerted).
 */
async function releaseOwnMistake(email: string, n: number): Promise<ReleasedRow[]> {
  const me = email.trim().toLowerCase();
  const mine = (await lookupNumber(n)).holds.filter(h => h.email === me);
  const released: ReleasedRow[] = [];
  let paying = false;
  for (const h of mine) {
    if (!isReleasable(h)) {
      paying = true;
      continue;
    }
    const row = await releaseNumberHold({
      sponsorshipId: h.sponsorshipId,
      number: n,
      email: me,
      status: h.status,
      actor: 'holder',
    });
    if (row) released.push(row);
  }
  if (released.length) {
    console.warn(`${LOG} ATTENTION ${me} released #${n} (said it was never theirs).`);
  }
  if (paying) {
    console.warn(`${LOG} ATTENTION ${me} switched away from #${n}, but pays monthly on it; left for Kevin.`);
    await alertKevinPayingSwitch(me, n);
  }
  return released;
}

/** The number inside a token, read without trusting it, only to fill
 *  in the form after an expired link so nobody has to remember it. */
function numberFromExpiredToken(token: string | null): number | null {
  try {
    const payload = JSON.parse(Buffer.from((token || '').split('.')[0], 'base64url').toString());
    return Number.isInteger(payload?.n) && payload.n > 0 && payload.n < 10000 ? payload.n : null;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('t');
  // Carried through to checkout when they came from the $25/mo button.
  const intentSuffix =
    request.nextUrl.searchParams.get('intent') === 'sponsor' ? '&intent=sponsor' : '';
  const verified = verifyClaimConfirmToken(token);
  if (!verified) {
    const n = numberFromExpiredToken(token);
    return NextResponse.redirect(`${SITE_URL}/signin?error=expired${n ? `&n=${n}` : ''}`);
  }
  const { email, shirtNumber, switchFrom } = verified;

  try {
    const identity = await resolveShirtNumberForClaim(shirtNumber);
    if (!identity || identity.reservedForAuction) {
      console.warn(
        `${LOG} ATTENTION #${shirtNumber} no longer resolves or is reserved; ${email} bounced.`
      );
      return NextResponse.redirect(`${SITE_URL}/signin?error=unavailable`);
    }
    const childContext = {
      id: identity.childUuid ?? '',
      childId: identity.childIdLegacy,
    };

    const existing =
      (await findSponsorshipForEmailAndClaimedNumber(email, shirtNumber)) ??
      (await findSponsorshipForEmailAndChild(email, childContext));
    let sponsorCode = existing?.sponsorCode ?? null;

    if (!sponsorCode) {
      const alreadyTaken = await isNumberClaimedByOtherEmail(
        shirtNumber,
        identity.childUuid ? null : identity.childIdLegacy,
        email
      );
      if (alreadyTaken) {
        console.warn(
          `${LOG} ATTENTION #${shirtNumber} was claimed by someone else before ${email} confirmed; nothing written.`
        );
        const told = await alertKevinBlockedClaim(email, shirtNumber, 'confirm-claim');
        return NextResponse.redirect(
          `${SITE_URL}/signin?error=number_claimed&n=${shirtNumber}${told ? '&told=1' : ''}`
        );
      }
      // "My shirt says #N, not the one you have": free the wrong one
      // first, so the claim below binds to that same row (one row, the
      // right number). If the claim then fails, the row goes back
      // exactly as it was: nobody ends up with nothing.
      const released = switchFrom ? await releaseOwnMistake(email, switchFrom) : [];
      let written;
      try {
        written = await bindOrCreateHolderClaim(email, identity, LOG);
      } catch (err) {
        for (const row of released) await restoreReleasedRow(row);
        throw err;
      }
      sponsorCode = written.sponsorCode;
      console.warn(
        `${LOG} ATTENTION claim CONFIRMED from inbox: ${email} now holds #${shirtNumber} via ${written.via} (${sponsorCode})${
          released.length ? `, switched from #${switchFrom}` : ''
        }.`
      );
    } else {
      // Already theirs. A switch link still means the other number
      // was never theirs.
      if (switchFrom) await releaseOwnMistake(email, switchFrom);
      console.log(
        `${LOG} #${shirtNumber} already belongs to ${email} (${sponsorCode}); signing in.`
      );
    }

    const recovery = makeRecoveryToken(sponsorCode, shirtNumber);
    return NextResponse.redirect(
      `${SITE_URL}/api/sponsor/recover/callback?t=${encodeURIComponent(recovery)}${intentSuffix}`
    );
  } catch (err) {
    console.error(`${LOG} ATTENTION failed for ${email} #${shirtNumber}:`, err);
    return NextResponse.redirect(`${SITE_URL}/signin?error=unavailable`);
  }
}
