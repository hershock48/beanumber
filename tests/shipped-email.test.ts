import assert from 'node:assert/strict';
import { pieceName, shippedEmail } from '../src/lib/printful/shipped-email';
import { PACKING_SLIP_MESSAGE } from '../src/lib/printful/orders-copy';

assert.equal(pieceName('onyx'), 'shirt');
assert.equal(pieceName('long-sleeve'), 'long sleeve');
assert.equal(pieceName('hoodie'), 'hoodie');
assert.equal(pieceName(null), 'shirt');

const e = shippedEmail({ name: 'Ronna Smith', productId: 'hoodie', trackingUrl: 'https://t.example/1?a=1&b=2', carrier: 'USPS' });
assert.equal(e.subject, 'Your hoodie shipped.');
assert.match(e.html, /Hey Ronna,/);
assert.match(e.html, /on its way with USPS/);
assert.match(e.html, /href="https:\/\/t\.example\/1\?a=1&amp;b=2"/);
// The steps the insert card and letter sheet carry for in-house tees.
assert.match(e.html, /Find the number on the back/);
assert.match(e.html, /includes a letter to them and a letter back/);
assert.match(e.html, /Forward this email/);
// The number is never in the email: the reveal stays in the box.
assert.doesNotMatch(e.html.replace(/style="[^"]*"/g, ''), /#\d|\b0\d{3}\b/);
// House rule: no em dashes in buyer copy.
assert.doesNotMatch(e.html + PACKING_SLIP_MESSAGE, /—|&mdash;/);

const bare = shippedEmail({ name: null, productId: 'onyx' });
assert.equal(bare.subject, 'Your shirt shipped.');
assert.match(bare.html, /Hey there,/);
assert.doesNotMatch(bare.html, /Track the package/);

// The packing slip points to the email and still works for a gift.
assert.match(PACKING_SLIP_MESSAGE, /email/);
assert.match(PACKING_SLIP_MESSAGE, /beanumber\.org/);

console.log('shipped-email: ok');
