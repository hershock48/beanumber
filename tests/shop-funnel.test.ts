import assert from 'node:assert/strict';
import { funnelLines } from '../src/lib/shop-funnel';
import { SHOP_EVENTS } from '../src/lib/track';

// The steps the shop sends are the steps the readout knows.
assert.deepEqual([...SHOP_EVENTS], [
  'shop_view',
  'add_to_cart',
  'cart_choice',
  'checkout_start',
  'purchase',
  'stay_offer_view',
  'stay_offer_click',
]);

// Nothing counted: zeros, and no share of nothing.
const empty = funnelLines({});
assert.equal(empty[0].value, '0');
assert.ok(empty.every(l => l.note === undefined), 'a share of zero is not printed');

// A week of traffic.
const lines = funnelLines({
  shop_view: { times: 260, people: 200, withMonthly: 0 },
  add_to_cart: { times: 70, people: 50, withMonthly: 30 },
  checkout_start: { times: 22, people: 20, withMonthly: 11 },
  purchase: { times: 10, people: 10, withMonthly: 4 },
  stay_offer_view: { times: 6, people: 6, withMonthly: 0 },
  stay_offer_click: { times: 3, people: 3, withMonthly: 0 },
});
const by = (label: string) => lines.find(l => l.label === label);
assert.equal(by('Opened the shop')?.value, '200');
assert.equal(by('Added a piece')?.value, '50');
assert.equal(by('Added a piece')?.note, '25% of those who opened it');
assert.equal(by('Started checkout')?.note, '40% of those who added a piece');
// The $25 a month is a share of checkouts, not of people.
assert.equal(by('Checkouts with the $25 a month')?.value, '11 of 22');
assert.equal(by('Checkouts with the $25 a month')?.note, '50%');
assert.equal(by('Bought')?.note, '50% of those who started checkout');
assert.equal(by('Bought with the $25 a month')?.value, '4 of 10');
assert.equal(by('Said yes to it')?.note, '50% of those who saw it');

console.log('shop-funnel: ok');
