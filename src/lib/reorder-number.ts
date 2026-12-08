/**
 * Which number a reorder prints.
 *
 * A reorder is "another shirt with my number", so the number is the one
 * the sponsor holds: the number they claimed, written on their
 * sponsorship row. Only rows from before claims were recorded have no
 * claimed number, and those fall back to their kid's own number.
 *
 * The kid's own number is never used when a claimed number exists. The
 * school has one row per kid, so a holder of #230 is tied to a kid whose
 * own number is somewhere in the first run, and printing that would put
 * a number on the shirt that is not the buyer's.
 *
 * The card sends the number it showed. If that is not the number the
 * buyer holds, the order stops before the card is charged.
 */
export type ReorderNumber =
  | { ok: true; number: number }
  | { ok: false; reason: 'none' }
  | { ok: false; reason: 'mismatch'; held: number };

const valid = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0;

export function reorderNumber(opts: {
  /** sponsorships.claimed_shirt_number */
  claimed: number | null | undefined;
  /** children.shirt_number of the kid the row is tied to */
  childNumber: number | null | undefined;
  /** The number the card showed, when it sent one. */
  shown?: number | null;
}): ReorderNumber {
  const held = valid(opts.claimed) ? opts.claimed : valid(opts.childNumber) ? opts.childNumber : null;
  if (held == null) return { ok: false, reason: 'none' };
  if (opts.shown != null && opts.shown !== held) return { ok: false, reason: 'mismatch', held };
  return { ok: true, number: held };
}
