import assert from 'node:assert/strict';
import { HOME_SPOTS, funnelLines, giftCardLines, homeLines, spotLines } from '../src/lib/shop-funnel';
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
  'home_view',
  'home_shop_click',
  'home_number_find',
  'gift_card_view',
  'gift_card_print',
]);

// The gift card: opened, and the share that pressed Print.
assert.deepEqual(giftCardLines({}), [
  { label: 'Opened the gift card', value: '0' },
  { label: 'Pressed Print', value: '0', note: undefined },
]);
assert.deepEqual(
  giftCardLines({
    gift_card_view: { times: 30, people: 20, withMonthly: 0 },
    gift_card_print: { times: 6, people: 5, withMonthly: 0 },
  }),
  [
    { label: 'Opened the gift card', value: '20' },
    { label: 'Pressed Print', value: '5', note: '25% of those who opened it' },
  ]
);

// The home page: visits, the share that went on to the shop, and numbers looked up.
assert.ok(homeLines({}).every(l => l.note === undefined));
const home = homeLines({
  home_view: { times: 500, people: 400, withMonthly: 0 },
  home_shop_click: { times: 130, people: 100, withMonthly: 0 },
  home_number_find: { times: 44, people: 40, withMonthly: 0 },
});
assert.deepEqual(home, [
  { label: 'Opened the home page', value: '400' },
  { label: 'Went on to the shop', value: '100', note: '25% of those who opened it' },
  { label: 'Typed a number into Find', value: '40', note: '10% of those who opened it' },
]);
// Buttons are listed busiest first, by their plain names; an unknown one keeps its own.
assert.deepEqual(
  spotLines([
    { spot: 'final-button', people: 3 },
    { spot: 'hero-button', people: 40 },
    { spot: 'something-new', people: 1 },
  ]),
  [
    { label: 'Get a Shirt, top of the page', value: '40' },
    { label: 'Get a Shirt, bottom of the page', value: '3' },
    { label: 'something-new', value: '1' },
  ]
);
// Every button name fits what /api/track accepts in that column.
for (const spot of Object.keys(HOME_SPOTS)) assert.match(spot, /^[a-z0-9-]{1,40}$/);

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
