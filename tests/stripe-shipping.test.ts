import test from 'node:test';
import assert from 'node:assert/strict';
import type Stripe from 'stripe';
import { isShippable, shippingFromSession } from '../src/lib/stripe-shipping';

// The shipping address moved inside the Checkout Session in Stripe's
// 2025 API versions. The webhook read the old spot and saved zip-only
// rows (ADDRESS MISSING, Nov to Dec 2026). These pin where we look.

const street = {
  line1: '123 Main St',
  line2: null,
  city: 'Marshall',
  state: 'MI',
  postal_code: '49068',
  country: 'US',
};
const zipOnly = { line1: null, line2: null, city: null, state: null, postal_code: '49068', country: 'US' };

function session(fields: Record<string, unknown>): Stripe.Checkout.Session {
  return fields as unknown as Stripe.Checkout.Session;
}

test('reads the address from collected_information (current API)', () => {
  const s = shippingFromSession(session({
    collected_information: { shipping_details: { name: 'Pat Buyer', address: street } },
    customer_details: { address: zipOnly },
  }));
  assert.equal(s.source, 'collected_information');
  assert.equal(s.name, 'Pat Buyer');
  assert.equal(s.address?.line1, '123 Main St');
  assert.ok(isShippable(s.address));
});

test('still reads shipping_details from an older-API event', () => {
  const s = shippingFromSession(session({
    shipping_details: { name: 'Pat Buyer', address: street },
    customer_details: { address: zipOnly },
  }));
  assert.equal(s.source, 'shipping_details');
  assert.ok(isShippable(s.address));
});

test('a zip-only billing address is not shippable', () => {
  const s = shippingFromSession(session({ customer_details: { address: zipOnly } }));
  assert.equal(s.source, 'billing');
  assert.equal(s.address?.postal_code, '49068');
  assert.equal(isShippable(s.address), false);
});

test('no address anywhere', () => {
  const s = shippingFromSession(session({}));
  assert.equal(s.source, 'none');
  assert.equal(s.address, null);
});
