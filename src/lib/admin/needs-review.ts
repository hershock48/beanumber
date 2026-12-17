import type { RosterKid } from './queries';

/**
 * Whether a kid is waiting on Kevin: the campus proposed a change that
 * isn't public yet, or left a note about them.
 *
 * `lastEditedBySimon` alone is not enough. A grade change saves
 * straight to the kid and leaves nothing to approve, yet it set that
 * stamp, so kids sat in the review queue with no way to clear them.
 * The roster count, the red dots and the queue all read this one rule.
 */
export function kidNeedsReview(
  kid: Pick<RosterKid, 'pendingDraft' | 'hasPendingIntake'>
): boolean {
  return Object.keys(kid.pendingDraft ?? {}).length > 0 || kid.hasPendingIntake;
}
