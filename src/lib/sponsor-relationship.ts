/**
 * Sponsor relationship detection — shared between /children/[N] and
 * /meet/[childId] so both surfaces recognize signed-in sponsors via
 * the same code path.
 *
 * The viewer's email comes from the sponsor_session cookie. The
 * Postgres lookup matches on both the new child UUID and the legacy
 * ChildID text column so this works during the transition window
 * regardless of which join key the sponsorship row carries.
 *
 * Returns null when there's no signed-in viewer or no matching
 * sponsorship, allowing the calling page to fall through to its
 * cold-visitor view.
 */

import { getViewerEmail } from '@/lib/sponsor-session';
import {
  getChildByChildId,
  getViewerSponsorshipForChild as getViewerSponsorshipForChildFromDb,
} from '@/lib/db/queries';
import { findStayForKid } from '@/lib/stay-for-kid';

export interface ViewerRelationship {
  /** 'sponsor' when Active + monthly > 0, 'holder' otherwise. */
  kind: 'sponsor' | 'holder';
  sponsorCode: string;
  monthlyAmount: number;
  /** ISO date when the sponsorship started, or undefined. */
  startDate?: string;
  /** ISO timestamp when the sponsor first revealed this kid. */
  childRevealedAt?: string;
}

/**
 * The viewer's verified email (signed sponsor_session cookie), or
 * null. Lives in sponsor-session.ts; re-exported so older imports
 * keep working.
 */
export { getViewerEmail };

/**
 * Returns the viewer's sponsorship of the given kid, if any.
 *
 * Accepts the kid's legacy ChildID (e.g. "HSP/BAN-002") so existing
 * callers don't need to change. We resolve the kid record once
 * here, then delegate to the typed queries.ts function which knows
 * how to match against both UUID and legacy ID columns.
 */
export async function getViewerSponsorshipForChild(
  childId: string
): Promise<ViewerRelationship | null> {
  if (!childId) return null;

  const email = await getViewerEmail();
  if (!email) return null;

  try {
    const child = await getChildByChildId(childId);
    if (!child) return null;

    const result = await getViewerSponsorshipForChildFromDb(email, {
      id: child.id,
      childId: child.childId,
    });
    if (!result) return null;

    // A Stay bought with the shirt that was never tied to the number
    // (src/lib/stay-for-number.ts). The viewer holds one of this
    // kid's numbers on a $0 row and pays monthly on a row with no kid
    // on it. They are this kid's sponsor, so /meet shows the sponsor
    // card and not a second ask for $25 a month. Nothing is written.
    if (result.kind === 'holder') {
      try {
        const found = await findStayForKid(email, { recordId: child.id });
        if (found) {
          return {
            kind: 'sponsor',
            sponsorCode: result.sponsorCode,
            monthlyAmount: Number(found.stay.monthlyAmount ?? 0),
            startDate:
              found.stay.sponsorshipStartDate ?? result.sponsorshipStartDate ?? undefined,
            childRevealedAt: result.childRevealedAt ?? undefined,
          };
        }
      } catch (err) {
        console.warn('[sponsor-relationship] Stay look failed, treating as holder', err);
      }
    }

    return {
      kind: result.kind,
      sponsorCode: result.sponsorCode,
      monthlyAmount: result.monthlyAmount,
      startDate: result.sponsorshipStartDate ?? undefined,
      childRevealedAt: result.childRevealedAt ?? undefined,
    };
  } catch (err) {
    console.warn('[sponsor-relationship] lookup failed', err);
    return null;
  }
}
