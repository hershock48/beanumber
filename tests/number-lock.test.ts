import assert from 'node:assert/strict';
import { classifyNumber, shirtNumberLabel } from '../src/lib/number-lock';
import { lowestFree } from '../src/lib/shirt-numbers';
import { abandonedCheckoutEmail, numberWatchEmail } from '../src/lib/number-emails';
import { restoreUrlFor, wantsReminder } from '../src/lib/abandoned-checkout';
import { itemsFromCheckoutMetadata } from '../src/lib/cart-restore';
import { mmss, secondsLeft } from '../src/lib/checkout-hold-client';

const EM_DASH = /—|&mdash;/;
const facts = { batchStart: 301, nextUp: 318, isOut: false, isPrinting: false };

// ── The lock rule
assert.deepEqual(classifyNumber(305, null), { state: 'open' }); // no Active batch: open
assert.deepEqual(classifyNumber(250, facts), { state: 'open' }); // below the batch
assert.deepEqual(classifyNumber(320, { ...facts, isOut: true }), { state: 'open' }); // printed, claimed or shipped
assert.deepEqual(classifyNumber(317, { ...facts, isPrinting: true }), { state: 'printing', n: 317 });
assert.deepEqual(classifyNumber(318, facts), { state: 'next', n: 318, nextUp: 318 });
assert.deepEqual(classifyNumber(316, facts), { state: 'next', n: 316, nextUp: 318 }); // held in a checkout
assert.deepEqual(classifyNumber(420, facts), { state: 'ahead', n: 420, nextUp: 318, distance: 102 });
assert.equal(shirtNumberLabel(7), '#0007');
assert.equal(shirtNumberLabel(318), '#0318');

// ── Picking numbers: lowest free, skipping taken and held
assert.deepEqual(lowestFree(301, 310, new Set([301, 302, 304])), [303]);
assert.deepEqual(lowestFree(301, 310, new Set([301, 302, 304]), 3), [303, 305, 306]);
assert.deepEqual(lowestFree(301, 302, new Set([301, 302])), []);

// ── Watch emails
const next = numberWatchEmail(420, 420, 'https://www.beanumber.org');
assert.equal(next.subject, "We're at #0420.");
assert.match(next.html, /next number up/);
assert.match(next.html, /href="https:\/\/www\.beanumber\.org\/shirts"/);
const passed = numberWatchEmail(420, 421, 'https://www.beanumber.org');
assert.equal(passed.subject, '#0420 just went out.');
assert.match(passed.html, /#0421/);
for (const e of [next, passed]) assert.doesNotMatch(e.html, EM_DASH);

// ── Abandoned checkout: only opted-in cart checkouts, and the email names no number
const base = { metadata: { order_type: 'cart' }, consent: { promotions: 'opt_in' }, customer_details: { email: 'a@b.co' } } as never;
assert.equal(wantsReminder(base), 'a@b.co');
assert.equal(wantsReminder({ ...(base as object), consent: { promotions: 'opt_out' } } as never), null);
assert.equal(wantsReminder({ ...(base as object), consent: null } as never), null);
assert.equal(wantsReminder({ ...(base as object), metadata: { order_type: 'christmas' } } as never), null);
// Closed at its own expiry: remind. Closed 20 minutes early because they opened a new checkout: don't.
assert.equal(wantsReminder({ ...(base as object), expires_at: 1000 } as never, 1005), 'a@b.co');
assert.equal(wantsReminder({ ...(base as object), expires_at: 2200 } as never, 1000), null);
assert.equal(restoreUrlFor('cs_test_123', 'https://x.org'), 'https://x.org/shirts?restore=cs_test_123');
const ab = abandonedCheckoutEmail('Ronna Smith', 'https://x.org/shirts?restore=cs_1');
assert.equal(ab.subject, 'Your shirt is still in your cart.');
assert.match(ab.html, /Hey Ronna,/);
assert.match(ab.html, /href="https:\/\/x\.org\/shirts\?restore=cs_1"/);
assert.doesNotMatch(ab.html.replace(/style="[^"]*"/g, ''), /#\d|\b0\d{3}\b/);
assert.doesNotMatch(ab.html, EM_DASH);
assert.match(abandonedCheckoutEmail(null, 'u').html, /Hey,/);
// The held-number line only when the checkout held a number.
assert.doesNotMatch(ab.html, /gone back in line/);
assert.match(abandonedCheckoutEmail('Ronna', 'u', true).html, /gone back in line/);

// ── Cart restore from checkout metadata
const restored = itemsFromCheckoutMetadata(JSON.stringify([
  { i: 0, s: 'onyx', z: 'L', m: 1 },
  { i: 1, s: 'nope', z: 'L', m: 0 },
  { i: 2, s: 'onyx', z: 'XXXL', m: 0 },
]));
assert.equal(restored.length, 1);
assert.deepEqual(restored[0], { shirtId: 'onyx', shirtName: 'Onyx', color: 'Onyx', size: 'L', continueMonthly: true, price: 25 });
assert.deepEqual(itemsFromCheckoutMetadata('not json'), []);
assert.deepEqual(itemsFromCheckoutMetadata(null), []);

// ── Countdown
const h = { sessionId: 'cs_1', url: 'u', numbers: [318], expiresAt: new Date(1_000_000 + 90_500).toISOString() };
assert.equal(secondsLeft(h, 1_000_000), 90);
assert.equal(secondsLeft(h, 9_999_999), 0);
assert.equal(mmss(90), '1:30');
assert.equal(mmss(1781), '29:41');

console.log('number-lock: ok');
