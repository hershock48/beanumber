/**
 * The arrive-by line on the shop (2026-12-08).
 *
 * Where the dates come from: Printful's "Holiday order deadlines 2026"
 * page (printful.com/holiday-order-deadlines, read 2026-12-08). For
 * pieces made in the US and shipped to a US address, Christmas 2026:
 * apparel December 9, home and living and accessories December 10,
 * both closing at the end of the day Pacific. Printful calls them
 * estimates and says they can change.
 *
 * Two things make our date earlier than Printful's:
 *   - An order lands at Printful as a draft, and the clock starts when
 *     Kevin confirms it, not when the buyer pays. The cut-off here is
 *     6 pm Eastern, which leaves him the evening.
 *   - A cart can mix a hoodie and a mug, and a mixed order goes by the
 *     earlier date, so one date is shown for everything.
 *
 * After the cut-off the line says so plainly until Christmas, then
 * goes away. Next year: set the new dates or delete the two constants.
 *
 * After the cut-off the line also points gift buyers at /gift/card, a
 * card to print and hand over on the day while the piece is being made.
 */

/** 6 pm Eastern, Wednesday December 9, 2026. */
export const CHRISTMAS_CUTOFF = new Date('2026-12-09T23:00:00Z');
/** The end of Christmas Day, Eastern. */
export const CHRISTMAS_OVER = new Date('2026-12-26T05:00:00Z');

export interface ArriveBy {
  /** True while an order placed now is expected by Christmas. */
  inTime: boolean;
  line: string;
  /** Words for the link to the printable gift card; only after the cut-off. */
  cardLink?: string;
}

/** The printable card a gift buyer hands over while the piece is being made. */
export const GIFT_CARD_PATH = '/gift/card';

export function arriveBy(now: Date): ArriveBy | null {
  if (now.getTime() < CHRISTMAS_CUTOFF.getTime()) {
    return {
      inTime: true,
      line: "Want it by Christmas? Order by 6 pm Eastern on Wednesday, December 9 (US addresses). That date is our printer's estimate.",
    };
  }
  if (now.getTime() < CHRISTMAS_OVER.getTime()) {
    return {
      inTime: false,
      line: 'Ordered today, it will most likely arrive after Christmas. Every piece is printed to order and takes about two weeks.',
      cardLink: 'Giving it as a gift? Print a card to hand over on the day.',
    };
  }
  return null;
}
