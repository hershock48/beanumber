import assert from 'node:assert/strict';
import {
  alreadySponsoringMessage,
  isPayingRow,
  subscriptionIsForChild,
  welcomeFromCheckout,
} from '../src/lib/sponsor-checkout-guard';

// Paying means Active and more than $0. A Holder, a $0 Active row and
// no row at all may start a sponsorship.
assert.equal(isPayingRow({ status: 'Active', monthlyAmount: '25.00' }), true);
assert.equal(isPayingRow({ status: 'Active', monthlyAmount: 0 }), false);
assert.equal(isPayingRow({ status: 'Holder', monthlyAmount: '0' }), false);
assert.equal(isPayingRow({ status: 'Cancelled', monthlyAmount: '25' }), false);
assert.equal(isPayingRow(null), false);

// A live subscription only counts when it is a sponsorship of this kid.
assert.equal(subscriptionIsForChild({ order_type: 'sponsorship', child_record_id: 'kid-a' }, 'kid-a'), true);
assert.equal(subscriptionIsForChild({ order_type: 'sponsorship', child_record_id: 'kid-b' }, 'kid-a'), false);
assert.equal(subscriptionIsForChild({ order_type: 'donation', child_record_id: 'kid-a' }, 'kid-a'), false);
assert.equal(subscriptionIsForChild({}, 'kid-a'), false);
assert.equal(subscriptionIsForChild({ order_type: 'sponsorship', child_record_id: '' }, ''), false);

// The message names the kid by first name and says no money moved.
assert.match(alreadySponsoringMessage('Naume Akello'), /already sponsor Naume every month/);
assert.match(alreadySponsoringMessage('Naume Akello'), /Nothing new was charged/);
assert.match(alreadySponsoringMessage(''), /already have this monthly sponsorship/);

// The thank-you page: a finished sponsorship names the kid and the page
// to go back to. The claimed number wins over the page number.
const done = {
  mode: 'subscription',
  status: 'complete',
  metadata: { order_type: 'sponsorship', child_display_name: 'Naume Akello', claim_shirt_number: '70', page_shirt_number: '48' },
};
assert.deepEqual(welcomeFromCheckout(done), { childDisplayName: 'Naume Akello', firstName: 'Naume', number: 70 });
assert.equal(
  welcomeFromCheckout({ ...done, metadata: { ...done.metadata, claim_shirt_number: '' } })?.number,
  48
);
assert.equal(
  welcomeFromCheckout({ ...done, metadata: { order_type: 'sponsorship', child_display_name: 'Naume' } })?.number,
  null
);
// Anything else gets the plain page: unpaid, a shirt order, no name, junk numbers.
assert.equal(welcomeFromCheckout({ ...done, status: 'open' }), null);
assert.equal(welcomeFromCheckout({ ...done, mode: 'payment' }), null);
assert.equal(welcomeFromCheckout({ ...done, metadata: { order_type: 'shirt', child_display_name: 'Naume' } }), null);
assert.equal(welcomeFromCheckout({ ...done, metadata: { order_type: 'sponsorship' } }), null);
assert.equal(
  welcomeFromCheckout({ ...done, metadata: { order_type: 'sponsorship', child_display_name: 'Naume', page_shirt_number: '12abc' } })?.number,
  null
);
assert.equal(welcomeFromCheckout(null), null);
