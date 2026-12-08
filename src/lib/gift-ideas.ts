/**
 * The "Add a gift" strip in the cart (src/components/CartDrawer.tsx).
 *
 * Kevin, 2026-12-07: offer the gifts at checkout. Stripe's own checkout
 * page cannot offer them (our lines are priced on the fly, and its
 * cross-sell needs a fixed catalog price), so the cart does, right
 * above the total, where one tap adds one.
 *
 * Only the gifts shelf, only pieces that are switched on, and only
 * one-size pieces, so a tap needs no size pick. A gift already in the
 * cart drops off the list. Best earner first: after Printful's cost and
 * its shipping the ornament leaves about $10, the mug and the tote about
 * $8, the sticker about $2.
 */

import { PRODUCTS, type Product } from './products';

/** The most lines a cart takes (cartSchema in api/create-cart-checkout). */
export const MAX_CART_ITEMS = 10;

const ORDER = ['ornament', 'mug', 'tote', 'sticker'];
const rank = (id: string) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);

export function giftIdeas(cartProductIds: string[], products: Product[] = PRODUCTS): Product[] {
  if (cartProductIds.length === 0 || cartProductIds.length >= MAX_CART_ITEMS) return [];
  return products
    .filter(
      p =>
        p.shelf === 'gifts' &&
        p.available &&
        p.fulfillment === 'printful' &&
        p.sizes.length === 1 &&
        p.colors.length > 0 &&
        !cartProductIds.includes(p.id)
    )
    .sort((a, b) => rank(a.id) - rank(b.id));
}
