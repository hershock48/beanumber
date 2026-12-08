/**
 * Custom numbers: a sponsor picks the number on the back instead of
 * getting the next one up.
 *
 * The rules (Kevin, 2026-12-04):
 *   - it costs more than the piece (CUSTOM_NUMBER_PREMIUM, a one-time
 *     line at checkout)
 *   - it needs the $25 a month on the same piece: a picked number is a
 *     sponsor's thing
 *   - it is printed to order, so Printful pieces only
 *
 * Which numbers: any free number in the Active batch. Every number there
 * already resolves to a kid, so picking the number never picks the kid;
 * the reveal still happens on the site. Numbers below the batch were
 * printed in-house and are not all recorded, and numbers above it point
 * at no kid yet, so neither is offered.
 *
 * The pick rides the checkout as `k` in items_json, is held for the
 * checkout like any other number (number_holds.custom), and lands on the
 * fulfillment row's notes as its own line, where the number assignment
 * reads it. A pick that was lost anyway (the hold ran out and someone
 * else paid first) gets the next number and an alert to Kevin, who
 * refunds the premium.
 *
 * Pure: no database, safe on the client.
 */

/** Off until Kevin sets the price and opens it. */
export const CUSTOM_NUMBERS_ON = false;

/** PLACEHOLDER: Kevin has not set the price. One-time dollars on top of the piece. */
export const CUSTOM_NUMBER_PREMIUM = 25;

/** "#0318": how the site writes a shirt number. */
export function formatShirtNumber(n: number): string {
  return `#${String(n).padStart(4, '0')}`;
}

/** Can this line carry a picked number? */
export function canPickNumber(opts: { fulfillment?: 'inhouse' | 'printful' | null; continueMonthly: boolean }): boolean {
  return CUSTOM_NUMBERS_ON && opts.fulfillment === 'printful' && opts.continueMonthly;
}

/** What a buyer types: "318", "#0318", " 318 ". Null when it is not a number. */
export function parseWantedNumber(text: string | number | null | undefined): number | null {
  const s = String(text ?? '').trim().replace(/^#/, '');
  if (!/^\d{1,5}$/.test(s)) return null;
  const n = parseInt(s, 10);
  return n >= 1 ? n : null;
}

export type CustomNumberVerdict = 'ok' | 'outside' | 'taken';

/** Whether `n` can be picked, given the Active batch and what is already spoken for. */
export function judgeCustomNumber(n: number, lo: number, hi: number, unavailable: Set<number>): CustomNumberVerdict {
  if (n < lo || n > hi) return 'outside';
  return unavailable.has(n) ? 'taken' : 'ok';
}

/** What the buyer reads for each verdict. */
export function customNumberMessage(n: number, verdict: CustomNumberVerdict, lo?: number, hi?: number): string {
  if (verdict === 'ok') return `${formatShirtNumber(n)} is open. It's yours once you check out.`;
  if (verdict === 'taken') return `${formatShirtNumber(n)} is already on someone's shirt. Try another.`;
  return lo != null && hi != null
    ? `Pick a number from ${lo} to ${hi}. Those are the numbers our shirts are on right now.`
    : 'That number is not open.';
}

const NOTE_PREFIX = 'Custom number: ';

/** The notes line the webhook writes. Empty string when there is no pick. */
export function customNumberNotesLine(n: number | null | undefined): string {
  return n != null && Number.isInteger(n) && n > 0 ? `\n${NOTE_PREFIX}${n}` : '';
}

/** Reads the pick back off fulfillments.notes. */
export function customNumberFromNotes(notes: string | null | undefined): number | null {
  const line = String(notes ?? '')
    .split('\n')
    .find(l => l.startsWith(NOTE_PREFIX));
  return line ? parseWantedNumber(line.slice(NOTE_PREFIX.length)) : null;
}
