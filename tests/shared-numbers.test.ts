import assert from 'node:assert/strict';
import { cartLeaders, followsAnotherPiece, numberLeaders, numbersInOrder, settleCart } from '../src/lib/shared-numbers';
import { shirtConfirmationEmail } from '../src/lib/shirt-confirmation-email';

const p = (productId: string, printful = true) => ({ productId, printful });

// Only the sticker follows.
assert.equal(followsAnotherPiece('sticker'), true);
for (const id of ['onyx', 'hoodie', 'mug', 'ornament', 'tote', 'gold', '', 'nope']) assert.equal(followsAnotherPiece(id), false, id);
assert.equal(followsAnotherPiece(null), false);

// A shirt and a sticker: one number. Either cart order.
assert.deepEqual(numberLeaders([p('hoodie'), p('sticker')]), [null, 0]);
assert.deepEqual(numberLeaders([p('sticker'), p('hoodie')]), [1, null]);
assert.equal(numbersInOrder([p('hoodie'), p('sticker')]), 1);

// A sticker alone, or two of them alone: each its own number.
assert.deepEqual(numberLeaders([p('sticker')]), [null]);
assert.deepEqual(numberLeaders([p('sticker'), p('sticker')]), [null, null]);

// An in-house tee comes off a pile with a number the site never picked,
// so there is nothing for the sticker to follow.
assert.deepEqual(numberLeaders([p('onyx', false), p('sticker')]), [null, null]);
assert.equal(numbersInOrder([p('onyx', false), p('sticker')]), 2);

// Two stickers on one piece both carry its number.
assert.deepEqual(numberLeaders([p('hoodie'), p('sticker'), p('sticker')]), [null, 0, 0]);
// Two pieces, two stickers: one each, in cart order. A third goes round again.
assert.deepEqual(numberLeaders([p('hoodie'), p('crewneck'), p('sticker'), p('sticker')]), [null, null, 0, 1]);
assert.deepEqual(numberLeaders([p('hoodie'), p('crewneck'), p('sticker'), p('sticker'), p('sticker')]), [null, null, 0, 1, 0]);
assert.equal(numbersInOrder([p('hoodie'), p('crewneck'), p('sticker')]), 2);

// Clothes before the mug and the ornament, whatever the cart order.
assert.deepEqual(numberLeaders([p('mug'), p('sticker'), p('hoodie')]), [null, 2, null]);
assert.deepEqual(numberLeaders([p('ornament'), p('tote'), p('sticker')]), [null, null, 1]);
// With only a mug in the cart, the sticker follows the mug.
assert.deepEqual(numberLeaders([p('mug'), p('sticker')]), [null, 0]);

// The cart: the $25 a month and a picked number come off a following sticker.
const cart = [
  { shirtId: 'sticker', continueMonthly: true, customNumber: 412 },
  { shirtId: 'hoodie', continueMonthly: true, customNumber: 405 },
];
assert.deepEqual(cartLeaders(cart), [1, null]);
assert.deepEqual(settleCart(cart), [
  { shirtId: 'sticker', continueMonthly: false, customNumber: undefined },
  { shirtId: 'hoodie', continueMonthly: true, customNumber: 405 },
]);
// "Sticker + Stay" next to a plain hoodie: the $25 a month moves to the
// hoodie (same kid) instead of vanishing.
assert.deepEqual(settleCart([{ shirtId: 'hoodie', continueMonthly: false }, { shirtId: 'sticker', continueMonthly: true }]), [
  { shirtId: 'hoodie', continueMonthly: true },
  { shirtId: 'sticker', continueMonthly: false, customNumber: undefined },
]);
// The other way round: a sticker that had Stay, then a hoodie is added.
assert.deepEqual(settleCart([{ shirtId: 'sticker', continueMonthly: true }, { shirtId: 'hoodie', continueMonthly: false }]), [
  { shirtId: 'sticker', continueMonthly: false, customNumber: undefined },
  { shirtId: 'hoodie', continueMonthly: true },
]);
// Two stickers with Stay on two pieces: one sponsorship per number, each on its own piece.
assert.deepEqual(
  settleCart([
    { shirtId: 'hoodie', continueMonthly: false },
    { shirtId: 'crewneck', continueMonthly: false },
    { shirtId: 'sticker', continueMonthly: true },
    { shirtId: 'sticker', continueMonthly: true },
  ]).map(i => i.continueMonthly),
  [true, true, false, false]
);
// Two stickers on one piece ask for one sponsorship, not two.
assert.deepEqual(
  settleCart([{ shirtId: 'hoodie', continueMonthly: false }, { shirtId: 'sticker', continueMonthly: true }, { shirtId: 'sticker', continueMonthly: true }]).map(i => i.continueMonthly),
  [true, false, false]
);
// The tees print at Printful now (2026-12-07), so a sticker follows a tee like any other piece.
assert.deepEqual(settleCart([{ shirtId: 'onyx', continueMonthly: false }, { shirtId: 'sticker', continueMonthly: true }]), [
  { shirtId: 'onyx', continueMonthly: true },
  { shirtId: 'sticker', continueMonthly: false, customNumber: undefined },
]);
// Settling twice changes nothing more.
const once = settleCart([{ shirtId: 'hoodie', continueMonthly: false }, { shirtId: 'sticker', continueMonthly: true }]);
assert.equal(settleCart(once), once);
// A sticker alone keeps both, and a settled cart comes back as the same array.
const alone = [{ shirtId: 'sticker', continueMonthly: true, customNumber: 412 }];
assert.equal(settleCart(alone), alone);
const settled = [{ shirtId: 'hoodie', continueMonthly: true }, { shirtId: 'sticker', continueMonthly: false }];
assert.equal(settleCart(settled), settled);

// The order confirmation: two pieces on one number is one kid.
// The number is passed in, the way a caller that knows it would, so the "names no number" check below means something.
const order = { email: 'a@b.co', name: 'Ada Buyer', shirtName: '2 shirts', shirtColor: 'assorted', shirtSize: 'assorted', amount: 58, printful: true, where: 'on it', shirtNumber: 412 };
const one = shirtConfirmationEmail({ ...order, lines: ['Hoodie · Black · L', 'Sticker'], numbers: 1 }, 'https://www.beanumber.org').html;
assert.match(one, /They carry the same number, and that number belongs to a real child/);
assert.match(one, /enter your number, and meet them: their name, their face, their story/);
assert.match(one, /how to send your kid the letter that comes with your order/);
assert.doesNotMatch(one, /its own number|each kid|enter each number/);

// Three pieces on two numbers: two kids, and the sticker is explained.
const two = shirtConfirmationEmail({ ...order, lines: ['Hoodie · Black · L', 'Crewneck · Navy · M', 'Sticker'], numbers: 2 }, 'https://www.beanumber.org').html;
assert.match(two, /A sticker carries the same number as the piece it came with, and every number belongs/);
assert.match(two, /enter each number/);
assert.doesNotMatch(two, /Every piece has its own number/);

// No sticker sharing: the copy is what it was.
const plain = shirtConfirmationEmail({ ...order, lines: ['Hoodie · Black · L', 'Mug'] }, 'https://www.beanumber.org').html;
assert.match(plain, /Every piece has its own number, and every number belongs/);
assert.match(plain, /how to send each kid the letter that comes with their piece/);

// None of them names the number, padded or not.
for (const html of [one, two, plain]) assert.doesNotMatch(html, /412/);

console.log('shared-numbers: ok');
