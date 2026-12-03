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
  /**
   * The penpal box for a group. Visitors who don't hold the number
   * see who writes to this kid instead of a $25/mo checkout (which
   * would hand the number to whoever paid first). The holder, once
   * signed in and sponsoring, gets the normal composer with these
   * upload words.
   */
  penpal: {
    heading: string;
    body: string;
    signInLabel: string;
    signInNote: string;
    letterUploadLabel: string;
    letterUploadHint: string;
  };
}

const DEDICATIONS: Record<number, NumberDedication> = {
  // Kevin, 2026-12-03. #231 was moved to Jochebed for this class (see
  // the "Batch 3 (#231)" row in batches).
  231: {
    eyebrow: 'Sponsored by a classroom',
    thanked: 'Mrs. Wood’s First Grade Classroom',
    body: 'A whole first grade pitched in to buy shirt #231 and sponsor Jochebed for the year.',
    claimLabel: 'Your class’s shirt? Claim #231',
    penpal: {
      heading: 'Mrs. Wood’s class writes to Jochebed.',
      body: 'The class sends their letters from this page, all of them in one upload. Jochebed writes back to the whole class in her own handwriting, and the campus team translates both ways.',
      signInLabel: 'Mrs. Wood, sign in',
      signInNote: 'The class’s letters go out under Mrs. Wood’s sign-in.',
      letterUploadLabel: 'Upload the class’s letters',
      letterUploadHint: 'One PDF with every letter works best. A phone photo of one letter works too.',
    },
  },
};

export function dedicationForNumber(n: number): NumberDedication | null {
  return DEDICATIONS[n] ?? null;
}
