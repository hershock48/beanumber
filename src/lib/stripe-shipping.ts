/**
 * Where a Checkout Session keeps the shipping address the buyer typed.
 *
 * Stripe moved it in API version 2025-03-31.basil: it used to sit at
 * session.shipping_details and now sits at
 * session.collected_information.shipping_details. The webhook only read
 * the old spot, so from the API upgrade on every shirt order fell back
 * to the billing address, which Checkout fills with a zip code and
 * nothing else. The admin queue then showed ADDRESS MISSING
 * (2026-12-03, two orders: Nov 16 and Dec 3).
 *
 * Read the new spot, then the old one (an event built on an older API
 * version still uses it), then the billing address as a last resort.
 */

import type Stripe from 'stripe';

export interface CheckoutAddress {
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  postal_code?: string;
  country?: string;
}

export interface CheckoutShipping {
  /** The name typed on Stripe's shipping form, when there is one. */
  name: string | null;
  address: CheckoutAddress | null;
  /** Where the address came from, for the logs. */
  source: 'collected_information' | 'shipping_details' | 'billing' | 'none';
}

type AddressLike = {
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  state?: string | null;
  postal_code?: string | null;
  country?: string | null;
} | null | undefined;

function clean(a: AddressLike): CheckoutAddress | null {
  if (!a) return null;
  return {
    line1: a.line1 || undefined,
    line2: a.line2 || undefined,
    city: a.city || undefined,
    state: a.state || undefined,
    postal_code: a.postal_code || undefined,
    country: a.country || undefined,
  };
}

/** True when the address has enough to put on a label. */
export function isShippable(a: CheckoutAddress | null | undefined): boolean {
  return !!(a && a.line1 && a.city && a.state && a.postal_code);
}

export function shippingFromSession(session: Stripe.Checkout.Session): CheckoutShipping {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const s = session as any;

  const collected = s.collected_information?.shipping_details;
  if (collected?.address?.line1) {
    return { name: collected.name || null, address: clean(collected.address), source: 'collected_information' };
  }

  const legacy = s.shipping_details;
  if (legacy?.address?.line1) {
    return { name: legacy.name || null, address: clean(legacy.address), source: 'shipping_details' };
  }

  const billing = session.customer_details?.address;
  if (billing) {
    return { name: null, address: clean(billing), source: 'billing' };
  }

  return { name: null, address: null, source: 'none' };
}

/**
 * Same as shippingFromSession, but when the event payload has no street
 * address and the session collected one, ask Stripe for the session
 * itself. The API answers in the version our client pins, whatever
 * version the webhook endpoint is set to.
 */
export async function shippingFromSessionOrStripe(
  stripe: Stripe,
  session: Stripe.Checkout.Session,
): Promise<CheckoutShipping> {
  const first = shippingFromSession(session);
  if (isShippable(first.address)) return first;
  if (!session.shipping_address_collection) return first;
  try {
    const fresh = await stripe.checkout.sessions.retrieve(session.id);
    const second = shippingFromSession(fresh);
    if (isShippable(second.address)) return second;
  } catch (err) {
    console.error(`[shipping] could not re-read session ${session.id}:`, err);
  }
  return first;
}
