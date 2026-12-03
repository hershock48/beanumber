import assert from 'node:assert/strict';
import { SHIPPING_DOLLARS, shippingDollarsFor } from '../src/lib/shipping';

const base = { itemCount: 1, startsSponsorship: false, isMonthlySponsor: false, freeWindow: false };

assert.equal(shippingDollarsFor(base), SHIPPING_DOLLARS);
// Shirt count no longer earns free shipping.
assert.equal(shippingDollarsFor({ ...base, itemCount: 2 }), SHIPPING_DOLLARS);
assert.equal(shippingDollarsFor({ ...base, itemCount: 5 }), SHIPPING_DOLLARS);
// Sponsoring does.
assert.equal(shippingDollarsFor({ ...base, startsSponsorship: true }), 0);
assert.equal(shippingDollarsFor({ ...base, isMonthlySponsor: true }), 0);
assert.equal(shippingDollarsFor({ ...base, freeWindow: true }), 0);
assert.equal(shippingDollarsFor({ ...base, itemCount: 0 }), 0);

console.log('shipping: ok');
