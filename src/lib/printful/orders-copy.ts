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

/** "shirt", "long sleeve" or "hoodie": what the buyer calls the piece. */
export function packingSlipMessage(piece: string): string {
  return [
    'This Number has a name. (Thanks to you!)',
    '',
    "There's a kid at our school in Northern Uganda waiting to meet you. The number on the back is theirs. Go to beanumber.org, enter it, and meet them.",
    '',
    `Your ${piece} comes with one letter to them and one letter back. The steps are on their page.`,
    '',
    'The shirt is how you meet them. $25 a month is how you stay.',
  ].join('\n');
}

/** The tee version, for docs and tests. */
export const PACKING_SLIP_MESSAGE = packingSlipMessage('shirt');

/**
 * Logo Printful prints on the packing slip (converted to 1-bit black and
 * white). Rendered from logo-be-a-number-primary-black.svg; the .jpg of
 * that name is an old "be." grid, not the mark.
 */
export const PACKING_SLIP_LOGO = 'https://www.beanumber.org/packing-slip-logo.png';
