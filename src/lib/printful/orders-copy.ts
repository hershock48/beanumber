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

import { isPlaceholderName } from '../greeting-name';

/**
 * The slip for one order line. `piece` is "shirt", "long sleeve" or
 * "hoodie": what the buyer calls it. `sponsoring` is true when the
 * buyer started the $25 a month with this piece (the cart's monthly
 * opt-in), so the slip thanks them for it instead of asking for it.
 */
export function packingSlipMessage(
  piece: string,
  opts: { sponsoring?: boolean; giftNote?: string | null; giftFrom?: string | null; where?: string; sameNumberAs?: string | null; reorder?: boolean } = {}
): string {
  // Where the number is: "on the back" unless the piece says otherwise (numberPlace).
  const where = opts.where || 'on the back';
  // Each version lists its paragraphs longest first. fitSlip keeps the
  // first one that fits Printful's 300 characters with the gift note on
  // top, so a long gift note costs our extra lines, never the note.
  // A reorder: the buyer already holds this number and knows the kid,
  // so nothing here says "meet them" or promises a second letter. The
  // last line is for whoever they hand the extra one to.
  if (opts.reorder) {
    return fitSlip(opts, [
      [
        'Same Number. Same kid.',
        `The number ${where} is the one you already hold, the same kid at our school in Northern Uganda.`,
        `Is this ${piece} for someone else? They can enter the number at beanumber.org to see who it belongs to.`,
      ],
      ['Same Number. Same kid.', `The number ${where} is the one you already hold.`],
    ]);
  }
  const head = 'This Number has a name.';
  const meet = `There's a kid in Northern Uganda waiting to meet you. The number ${where} is theirs. Enter it at beanumber.org.`;
  const short = `This Number has a name. Enter the number ${where} at beanumber.org to meet them.`;
  if (opts.sponsoring) {
    return fitSlip(opts, [
      [head, meet, 'Your $25 a month is already going to them. Write to them from their page, and they write back by hand.'],
      [head, meet],
      [short],
    ]);
  }
  // A sticker that carries another piece's number is the same kid, so
  // the letter is the one the order already comes with, not a second.
  const letter = opts.sameNumberAs
    ? `Same kid as your ${opts.sameNumberAs}. Your order comes with one letter to them and one back.`
    : `Your ${piece} comes with one letter to them and one letter back.`;
  return fitSlip(opts, [
    [head, meet, letter, `The ${piece} is how you meet them. $25 a month is how you stay.`],
    [head, meet, letter],
    [head, meet],
    [short],
  ]);
}

/** Printful refuses an order whose packing_slip.message is longer than this (400 from POST /orders). */
export const PACKING_SLIP_MAX = 300;

/**
 * The gift note on top, then the first version of our message that fits
 * under PACKING_SLIP_MAX. If even the shortest version does not fit
 * (a 150-character note signed by a very long name), the note is cut
 * to make room, because an order Printful refuses never ships at all.
 */
function fitSlip(
  opts: { giftNote?: string | null; giftFrom?: string | null },
  versions: string[][]
): string {
  const gift = giftNoteLines(opts.giftNote, opts.giftFrom);
  const build = (g: string[], v: string[]) => [...g, ...v.flatMap((p, i) => (i ? ['', p] : [p]))].join('\n');
  for (const v of versions) {
    const text = build(gift, v);
    if (text.length <= PACKING_SLIP_MAX) return text;
  }
  const last = versions[versions.length - 1];
  const room = PACKING_SLIP_MAX - build(giftNoteLines('x', opts.giftFrom), last).length + 1;
  const note = cutText(cleanGiftNote(opts.giftNote) ?? '', Math.max(0, room)).trim();
  return cutText(build(note ? giftNoteLines(note, opts.giftFrom) : [], last), PACKING_SLIP_MAX);
}

/**
 * Marker on fulfillments.notes for a line bought with the monthly
 * opt-in. The row has no monthly column, and the notes are what the
 * admin queue already shows, so the marker does both jobs: Kevin sees
 * it, and a Printful retry from admin still prints the sponsor slip.
 */
export const MONTHLY_NOTE = '+monthly';

export function notesSayMonthly(notes: string | null | undefined): boolean {
  // First line only: the gift note and the picked number ride below it,
  // and a buyer could type "+monthly" into the gift note.
  return !!notes && notes.split('\n')[0].includes(MONTHLY_NOTE);
}

/**
 * Marker on fulfillments.notes for a reorder: another shirt with the
 * number the buyer already holds (the card on their kid's page,
 * order_type portal_repeat). The row is created with that number, and
 * the marker tells everything downstream it is not a first shirt: the
 * slip and the shipped email skip the reveal, the drip does not start
 * over, the number never goes back to the pool, and its page stays open.
 */
export const REORDER_NOTE = '+reorder';

export function notesSayReorder(notes: string | null | undefined): boolean {
  // First line only, like the monthly marker.
  return !!notes && notes.split('\n')[0].includes(REORDER_NOTE);
}

/**
 * Marker on fulfillments.notes for a sticker that carries another
 * piece's number (src/lib/shared-numbers.ts), naming that piece the way
 * the buyer does: "+same number as the hoodie". Kevin sees it in the
 * admin queue, and the slip and the shipped email read it so they do
 * not promise a second letter for the same kid.
 */
const SAME_NUMBER_NOTE = '+same number as the ';

export function sameNumberNote(piece: string | null | undefined): string {
  return piece ? ` ${SAME_NUMBER_NOTE}${piece}` : '';
}

/** The piece a row's number is shared with ("hoodie"), or null. First line only, like the monthly marker. */
export function sameNumberAsFromNotes(notes: string | null | undefined): string | null {
  const first = String(notes ?? '').split('\n')[0];
  const at = first.indexOf(SAME_NUMBER_NOTE);
  if (at < 0) return null;
  const piece = /^[a-z][a-z-]*(?: [a-z][a-z-]*)?/.exec(first.slice(at + SAME_NUMBER_NOTE.length))?.[0];
  return piece || null;
}

/**
 * The buyer's gift note. Typed at checkout (Stripe custom field
 * "gift_note"), kept on fulfillments.notes as its own line, and printed
 * on the packing slip above our message. The person opening the box may
 * never see an email from us, so the slip is the only place it can go.
 */
export const GIFT_NOTE_FIELD = 'gift_note';
export const GIFT_NOTE_MAX = 150;
const GIFT_NOTE_PREFIX = 'Gift note: ';

/**
 * The first `max` characters, never half an emoji. An emoji is two
 * units in a JavaScript string, and one cut down the middle is invalid
 * text that can make the whole order request unreadable.
 */
function cutText(text: string, max: number): string {
  return text.slice(0, max).replace(/[\ud800-\udbff]$/, '');
}

/** One line, no control characters, no markup, capped. Empty is null. */
export function cleanGiftNote(raw: string | null | undefined): string | null {
  const text = String(raw ?? '')
    .replace(/[<>]/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cutText(text, GIFT_NOTE_MAX).trim() || null;
}

/** The notes line the webhook writes. Empty string when there is no note. */
export function giftNoteNotesLine(raw: string | null | undefined): string {
  const note = cleanGiftNote(raw);
  return note ? `\n${GIFT_NOTE_PREFIX}${note}` : '';
}

/** Reads the note back off fulfillments.notes. */
export function giftNoteFromNotes(notes: string | null | undefined): string | null {
  const line = String(notes ?? '')
    .split('\n')
    .find(l => l.startsWith(GIFT_NOTE_PREFIX));
  return line ? cleanGiftNote(line.slice(GIFT_NOTE_PREFIX.length)) : null;
}

/**
 * The note as the slip prints it, then a blank line. Signed with the
 * buyer's first name unless the note already carries it, so the person
 * opening the box knows who it is from.
 */
function giftNoteLines(raw: string | null | undefined, from: string | null | undefined): string[] {
  const note = cleanGiftNote(raw);
  if (!note) return [];
  // No name on file ("Anonymous") leaves the note unsigned.
  const first = isPlaceholderName(from) ? '' : String(from).trim().split(/\s+/)[0];
  // Already signed when the name stands as its own word ("Love, Jo",
  // not the "jo" inside "Enjoy").
  const named = first && new RegExp(`(^|[^\\p{L}])${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'iu').test(note);
  const signed = first && !named;
  return [note, ...(signed ? [`From ${first}`] : []), '', '* * *', ''];
}

/** The tee version, for docs and tests. */
export const PACKING_SLIP_MESSAGE = packingSlipMessage('shirt');

/**
 * Logo Printful prints on the packing slip (converted to 1-bit black and
 * white). Rendered from logo-be-a-number-primary-black.svg; the .jpg of
 * that name is an old "be." grid, not the mark.
 */
export const PACKING_SLIP_LOGO = 'https://www.beanumber.org/packing-slip-logo.png';

/**
 * One line per piece for Kevin's "New Shirt order" email, saying who is
 * making it and whether Printful has it. Until 2026-12-08 that email
 * was silent on this, and "no failure email came" was the only sign an
 * order had gone through. `number` is the formatted number (0305).
 */
export function adminMakerLine(p: {
  /** What the piece is, e.g. "hoodie, Onyx, M". */
  piece: string;
  maker: 'printful' | 'inhouse';
  /** Printful only: the hand-off result. Leave out for a hand-made piece. */
  sent?: { ok: boolean; status?: string | null; number?: string | null; error?: string | null } | null;
}): string {
  if (p.maker === 'inhouse') return `${p.piece}: made by hand, not sent to Printful`;
  // No result: the row could not be written, or a repeat of the same
  // payment notice lost a race with the first. Kevin should look.
  if (!p.sent) return `${p.piece}: NOT confirmed at Printful. Check the admin Printful tab.`;
  if (!p.sent.ok) {
    const why = (p.sent.error || 'no reason given').replace(/\s+/g, ' ').slice(0, 160);
    return `${p.piece}: NOT sent to Printful (${why}). Retry it in the admin Printful tab.`;
  }
  const number = p.sent.number ? `, number ${p.sent.number}` : '';
  const draft = (p.sent.status || '').toLowerCase() === 'draft';
  return `${p.piece}: sent to Printful${number}${draft ? '. It is a draft there until you confirm it' : ''}`;
}
