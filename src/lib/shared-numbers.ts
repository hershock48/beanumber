/**
 * A sticker bought with another piece carries that piece's number.
 *
 * Kevin, 2026-12-07: someone who adds a sticker to a shirt order
 * expects the sticker of their number, and an $8 sticker should not
 * use up a kid's number of its own. So in one order, every sticker
 * follows another Printful piece: the same number, the same kid.
 * A sticker bought alone still gets its own number.
 *
 * One rule, read by the cart (which piece a sticker follows, and that
 * the $25 a month goes on that piece instead), the checkout (how many
 * numbers to hold), the Stripe webhook (stickers are placed last) and
 * the number assignment (src/lib/shirt-numbers.ts). No database here,
 * so the cart can import it.
 */

import { getProduct } from './products';

/** A piece that follows another piece's number when bought with one. */
export function followsAnotherPiece(productId: string | null | undefined): boolean {
  return productId ? getProduct(productId)?.garment === 'sticker' : false;
}

export interface OrderPiece {
  productId: string | null | undefined;
  /** Printed at Printful, so its number is assigned by the site. In-house tees come off a pile. */
  printful: boolean;
}

/**
 * For each piece of one order, the index of the piece whose number it
 * carries, or null when it gets its own.
 *
 * Stickers follow the order's other Printful pieces: clothes and the
 * tote before the mug and the ornament, each group in cart order. The
 * first sticker follows the first of those, the second the second,
 * and round again when there are more stickers than pieces.
 */
export function numberLeaders(pieces: OrderPiece[]): Array<number | null> {
  const leaders: number[] = [];
  const keepsakes: number[] = [];
  pieces.forEach((p, i) => {
    if (!p.printful || followsAnotherPiece(p.productId)) return;
    const garment = p.productId ? getProduct(p.productId)?.garment : undefined;
    (garment === 'mug' || garment === 'ornament' ? keepsakes : leaders).push(i);
  });
  leaders.push(...keepsakes);

  let nth = 0;
  return pieces.map(p => {
    if (!p.printful || !followsAnotherPiece(p.productId) || leaders.length === 0) return null;
    return leaders[nth++ % leaders.length];
  });
}

/** How many different numbers the order carries. In-house tees count: each has one. */
export function numbersInOrder(pieces: OrderPiece[]): number {
  return numberLeaders(pieces).filter(l => l == null).length;
}

interface CartLine {
  shirtId: string;
  continueMonthly: boolean;
  customNumber?: number;
}

const isPrintful = (shirtId: string) => getProduct(shirtId)?.fulfillment === 'printful';

/** numberLeaders for cart lines. */
export function cartLeaders(items: Array<Pick<CartLine, 'shirtId'>>): Array<number | null> {
  return numberLeaders(items.map(i => ({ productId: i.shirtId, printful: isPrintful(i.shirtId) })));
}

/**
 * The cart with every following sticker set straight: no $25 a month
 * and no picked number of its own, because both belong to the piece it
 * follows. A $25 a month asked for on the sticker moves to that piece
 * (it is the same kid), so "Sticker + Stay" next to a hoodie, or a
 * hoodie added next to a sticker that had Stay, keeps the sponsorship.
 * A number picked on the sticker is let go: the piece it follows has
 * its own. Returns the same array when nothing changes.
 */
export function settleCart<T extends CartLine>(items: T[]): T[] {
  const leaders = cartLeaders(items);
  if (!items.some((item, i) => leaders[i] != null && (item.continueMonthly || item.customNumber != null))) return items;
  const stay = new Set<number>();
  items.forEach((item, i) => {
    const leader = leaders[i];
    if (leader != null && item.continueMonthly) stay.add(leader);
  });
  return items.map((item, i) => {
    if (leaders[i] != null) return { ...item, continueMonthly: false, customNumber: undefined };
    return stay.has(i) && !item.continueMonthly ? { ...item, continueMonthly: true } : item;
  });
}
