import test from 'node:test';
import assert from 'node:assert/strict';
import { isBanInbox, isReleasable, parseShirtNumbers, statusFor } from '../src/lib/number-status-rules';

test('parseShirtNumbers reads every number people type', () => {
  assert.deepEqual(parseShirtNumbers('34'), [34]);
  assert.deepEqual(parseShirtNumbers('#34 and #61'), [34, 61]);
  assert.deepEqual(parseShirtNumbers('34, 61, 34'), [34, 61]);
  assert.deepEqual(parseShirtNumbers('it says 0 then 513'), [513]);
  assert.deepEqual(parseShirtNumbers('no idea'), []);
  assert.deepEqual(parseShirtNumbers(''), []);
});

test('parseShirtNumbers skips a count of shirts', () => {
  assert.deepEqual(parseShirtNumbers('I have 2 shirts, 34 and 61'), [34, 61]);
  assert.deepEqual(parseShirtNumbers('3 of them: 12, 13, 14'), [12, 13, 14]);
  assert.deepEqual(parseShirtNumbers('2 tees #5 #6'), [5, 6]);
  // A shirt number followed by the word "shirt" is still a number.
  assert.deepEqual(parseShirtNumbers('#34 shirt'), [34]);
});

const KID = { exists: true };
const hold = (email: string, status: string, blocksClaim = status !== 'Cancelled') => ({
  email,
  status,
  blocksClaim,
});

test('statusFor: a number nobody holds is free to claim', () => {
  assert.equal(statusFor('a@x.com', KID, []), 'free');
});

test('statusFor: their own hold reads as yours, any case', () => {
  assert.equal(statusFor('A@X.com', KID, [hold('a@x.com', 'Holder')]), 'yours');
  assert.equal(statusFor('a@x.com', KID, [hold('a@x.com', 'Active')]), 'yours');
});

test('statusFor: someone else holding it blocks a claim, like the claim path', () => {
  assert.equal(statusFor('a@x.com', KID, [hold('b@x.com', 'Holder')]), 'taken');
  assert.equal(statusFor('a@x.com', KID, [hold('b@x.com', 'Active')]), 'taken');
});

test('statusFor: a cancelled hold does not block a claim (claim path ignores it)', () => {
  assert.equal(statusFor('a@x.com', KID, [hold('b@x.com', 'Cancelled')]), 'free');
});

test('statusFor: a hold that does not block (BAN inbox, no number recorded) reads free', () => {
  assert.equal(statusFor('a@x.com', KID, [hold('kevin@beanumber.org', 'Active', false)]), 'free');
  assert.equal(statusFor('a@x.com', KID, [hold('b@x.com', 'Holder', false)]), 'free');
});

test('statusFor: an auction kid refuses every claim', () => {
  assert.equal(statusFor('a@x.com', { exists: true, reserved: true }, []), 'taken');
});

test('statusFor: a number with no kid says so first', () => {
  assert.equal(statusFor('a@x.com', { exists: false }, []), 'no_kid');
  assert.equal(statusFor('a@x.com', { exists: false }, [hold('a@x.com', 'Holder')]), 'no_kid');
});

test('isBanInbox: kevin@ in any case, nobody else', () => {
  assert.equal(isBanInbox('Kevin@BeANumber.org '), true);
  assert.equal(isBanInbox('someone@example.com'), false);
  assert.equal(isBanInbox(null), false);
});

test('isReleasable: every hold except a live paying sponsorship', () => {
  assert.equal(isReleasable({ status: 'Holder', monthlyAmount: 0 }), true);
  assert.equal(isReleasable({ status: 'Cancelled', monthlyAmount: 0 }), true);
  assert.equal(isReleasable({ status: 'Cancelled', monthlyAmount: 25 }), true);
  assert.equal(isReleasable({ status: 'Holder', monthlyAmount: 25 }), true);
  assert.equal(isReleasable({ status: 'Active', monthlyAmount: 0 }), true);
  assert.equal(isReleasable({ status: 'Active', monthlyAmount: 25 }), false);
});
