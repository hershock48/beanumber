/**
 * What the person opening a Printful box reads on the packing slip.
 *
 * Printful prints no insert cards for us (Kevin, 2026-12-03: no
 * pack-ins), so the slip does the job of the folded "This Number has a
 * name" card: the kid is real, the number on the back is theirs, go meet
 * them. It also tells them about the included letter, because the person
 * opening the box may be a gift recipient who never sees our emails.
 *
 * Printful prints the message in a box under the item list, keeps line
 * breaks, and converts nothing else. Plain text only. It does not print
 * at Printful's backup or partner facilities, which is why the shipped
 * email repeats all of it.
 *
 * Lives apart from orders.ts so tests can read it without the database.
 */

/**
 * The slip for one order line. `piece` is "shirt", "long sleeve" or
 * "hoodie": what the buyer calls it. `sponsoring` is true when the
 * buyer started the $25 a month with this piece (the cart's monthly
 * opt-in), so the slip thanks them for it instead of asking for it.
 */
export function packingSlipMessage(piece: string, opts: { sponsoring?: boolean } = {}): string {
  const opening = [
    'This Number has a name. (Thanks to you!)',
    '',
    "There's a kid at our school in Northern Uganda waiting to meet you. The number on the back is theirs. Go to beanumber.org, enter it, and meet them.",
    '',
  ];
  if (opts.sponsoring) {
    return [
      ...opening,
      'Your $25 a month is already going to them. Write to them from their page, and they write back by hand.',
    ].join('\n');
  }
  return [
    ...opening,
    `Your ${piece} comes with one letter to them and one letter back. The steps are on their page.`,
    '',
    'The shirt is how you meet them. $25 a month is how you stay.',
  ].join('\n');
}

/**
 * Marker on fulfillments.notes for a line bought with the monthly
 * opt-in. The row has no monthly column, and the notes are what the
 * admin queue already shows, so the marker does both jobs: Kevin sees
 * it, and a Printful retry from admin still prints the sponsor slip.
 */
export const MONTHLY_NOTE = '+monthly';

export function notesSayMonthly(notes: string | null | undefined): boolean {
  return !!notes && notes.includes(MONTHLY_NOTE);
}

/** The tee version, for docs and tests. */
export const PACKING_SLIP_MESSAGE = packingSlipMessage('shirt');

/**
 * Logo Printful prints on the packing slip (converted to 1-bit black and
 * white). Rendered from logo-be-a-number-primary-black.svg; the .jpg of
 * that name is an old "be." grid, not the mark.
 */
export const PACKING_SLIP_LOGO = 'https://www.beanumber.org/packing-slip-logo.png';
