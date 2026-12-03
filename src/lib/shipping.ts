/**
 * Shirt shipping price, one rule for the cart preview and the checkout.
 *
 * Kevin, 2026-12-03: shipping should match what a Pirate Ship label
 * actually costs, and be free for sponsors instead of free on a shirt
 * count. Shirts are not where BAN makes money; the $25/mo is.
 *
 * Why one flat price: since USPS moved Ground Advantage to one price
 * per zone for anything under 1 lb (2026), one tee and two tees in a
 * poly mailer cost the same label, about $7.33 to $8.95 by zone. $8
 * covers the typical label. Change SHIPPING_DOLLARS here if Kevin's
 * Pirate Ship history says otherwise; nothing else needs to move.
 *
 * Free when any of:
 *   - the order starts a monthly sponsorship
 *   - the signed-in buyer already sponsors monthly (Active, > $0/mo)
 *   - the FREE_SHIPPING_UNTIL window is on (src/lib/free-shipping-window.ts)
 *
 * Sponsor reorders from the kid page (api/sponsor/portal-purchase)
 * were already free and stay that way.
 */

export const SHIPPING_DOLLARS = 8;

export interface ShippingInput {
  itemCount: number;
  /** The cart adds a monthly sponsorship to at least one shirt. */
  startsSponsorship: boolean;
  /** The signed-in buyer already has an Active monthly sponsorship. */
  isMonthlySponsor: boolean;
  /** FREE_SHIPPING_UNTIL is in effect. */
  freeWindow: boolean;
}

export function shippingDollarsFor(input: ShippingInput): number {
  if (input.itemCount <= 0) return 0;
  if (input.startsSponsorship || input.isMonthlySponsor || input.freeWindow) return 0;
  return SHIPPING_DOLLARS;
}
