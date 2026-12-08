/**
 * Which number a reorder prints.
 *
 * A reorder is "another shirt with my number", so the number is one the
 * buyer HOLDS: a number their email has claimed, on any of their rows.
 *
 * Read by email, not by one row (2026-12-08, second pass). A person can
 * have more than one sponsorship row, and the row the page posts is not
 * always the one carrying the claim:
 *
 *   - A holder who went monthly can have a Holder row with the claim and
 *     a separate Active row tied to the kid with no claim. Read by row,
 *     the Active one said "your number is the kid's own number", which
 *     is the wrong number for anyone past the first run.
 *   - A co-sponsor has an Active row tied to a kid and no claim, because
 *     someone else holds that kid's number. Read by row, they could
 *     order a shirt with the other person's number. The number belongs
 *     to one holder (CLAUDE.md, rule 4).
 *
 * The kid's own number is used only for a row from before claims were
 * recorded: this email has claimed nothing anywhere, and nobody else has
 * claimed that number.
 *
 * The card sends the number it showed. If that is not a number the
 * buyer holds, the order stops before the card is charged.
 */
export type ReorderNumber =
  | { ok: true; number: number }
  | { ok: false; reason: 'none' }
  | { ok: false; reason: 'mismatch'; held: number }
  | { ok: false; reason: 'not-holder' };

const valid = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0;

export function reorderNumber(opts: {
  /** sponsorships.claimed_shirt_number on the row the page posted. */
  claimed: number | null | undefined;
  /** Every number this buyer's email has claimed, on any Active or Holder row. */
  heldByBuyer?: ReadonlyArray<number | null | undefined>;
  /** children.shirt_number of the kid the row is tied to. */
  childNumber: number | null | undefined;
  /** True when the kid's own number is claimed by a different email. */
  childNumberClaimedByOther?: boolean;
  /** The number the card showed, when it sent one. */
  shown?: number | null;
}): ReorderNumber {
  const held = [...new Set([opts.claimed, ...(opts.heldByBuyer ?? [])].filter(valid))];

  if (held.length > 0) {
    if (opts.shown != null) {
      return held.includes(opts.shown)
        ? { ok: true, number: opts.shown }
        : { ok: false, reason: 'mismatch', held: held[0] };
    }
    // A page from before the card sent its number: the row's own claim,
    // or the buyer's only number. With several and no row claim there is
    // no telling which, so nothing is guessed.
    if (valid(opts.claimed)) return { ok: true, number: opts.claimed };
    return held.length === 1 ? { ok: true, number: held[0] } : { ok: false, reason: 'none' };
  }

  // This email has claimed no number anywhere.
  if (!valid(opts.childNumber)) return { ok: false, reason: 'none' };
  if (opts.childNumberClaimedByOther) return { ok: false, reason: 'not-holder' };
  if (opts.shown != null && opts.shown !== opts.childNumber) {
    return { ok: false, reason: 'mismatch', held: opts.childNumber };
  }
  return { ok: true, number: opts.childNumber };
}

/**
 * Whether the kid page shows the reorder card for this number. The same
 * rule as above, from the two facts the page has. The route decides
 * again when the order is placed; this only keeps the card away from
 * someone it would refuse.
 */
export function canReorderNumber(opts: {
  /** The number in the page's address. */
  pageNumber: number;
  /** Every number the viewer's email has claimed. */
  heldByViewer: ReadonlyArray<number | null | undefined>;
  /** True when the page's number is claimed by a different email. */
  claimedByOther: boolean;
}): boolean {
  const held = opts.heldByViewer.filter(valid);
  if (held.length > 0) return held.includes(opts.pageNumber);
  return !opts.claimedByOther;
}
