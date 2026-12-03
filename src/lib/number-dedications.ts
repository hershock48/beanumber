/**
 * Numbers someone else paid for as a group, thanked by name on the
 * kid page.
 *
 * A dedicated number swaps the anon "Sponsor {kid} for $25/mo" strip
 * at the top of /children/[N] for a thank-you card. Nothing else on
 * the page changes: the reveal, the profile and the claim door work
 * the same, so the teacher (or whoever holds the shirt) still claims
 * the number through /signin?n=N.
 *
 * Kept in code, not the database, because these are rare and each
 * one is worded by hand. Add a row, ship, done.
 */

export interface NumberDedication {
  /** Small gold line above the thanks. */
  eyebrow: string;
  /** Who is being thanked, shown large and in gold. */
  thanked: string;
  /** One or two sentences under it. */
  body: string;
  /** Claim link wording for a signed-out visitor. */
  claimLabel: string;
}

const DEDICATIONS: Record<number, NumberDedication> = {
  // Kevin, 2026-12-03. #231 was moved to Jochebed for this class (see
  // the "Batch 3 (#231)" row in batches).
  231: {
    eyebrow: 'Sponsored by a classroom',
    thanked: 'Mrs. Wood’s First Grade Classroom',
    body: 'A whole first grade pitched in to buy shirt #231 and sponsor Jochebed for the year.',
    claimLabel: 'Your class’s shirt? Claim #231',
  },
};

export function dedicationForNumber(n: number): NumberDedication | null {
  return DEDICATIONS[n] ?? null;
}
