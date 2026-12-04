import test from 'node:test';
import assert from 'node:assert/strict';
import { isReleasable, parseShirtNumbers, statusFor } from '../src/lib/number-status-rules';

test('parseShirtNumbers reads every number people type', () => {
  assert.deepEqual(parseShirtNumbers('34'), [34]);
  assert.deepEqual(parseShirtNumbers('#34 and #61'), [34, 61]);
  assert.deepEqual(parseShirtNumbers('34, 61, 34'), [34, 61]);
  assert.deepEqual(parseShirtNumbers('it says 0 then 513'), [513]);
  assert.deepEqual(parseShirtNumbers('no idea'), []);
  assert.deepEqual(parseShirtNumbers(''), []);
});

test('statusFor: a number nobody holds is free to claim', () => {
  assert.equal(statusFor('a@x.com', true, []), 'free');
});

test('statusFor: their own hold reads as yours, any case', () => {
  assert.equal(statusFor('A@X.com', true, [{ email: 'a@x.com', status: 'Holder' }]), 'yours');
  assert.equal(statusFor('a@x.com', true, [{ email: 'a@x.com', status: 'Active' }]), 'yours');
});

test('statusFor: someone else holding it blocks a claim, like the claim path', () => {
  assert.equal(statusFor('a@x.com', true, [{ email: 'b@x.com', status: 'Holder' }]), 'taken');
  assert.equal(statusFor('a@x.com', true, [{ email: 'b@x.com', status: 'Active' }]), 'taken');
});

test('statusFor: a cancelled hold does not block a claim (claim path ignores it)', () => {
  assert.equal(statusFor('a@x.com', true, [{ email: 'b@x.com', status: 'Cancelled' }]), 'free');
});

test('statusFor: a number with no kid says so first', () => {
  assert.equal(statusFor('a@x.com', false, []), 'no_kid');
  assert.equal(statusFor('a@x.com', false, [{ email: 'a@x.com', status: 'Holder' }]), 'no_kid');
});

test('isReleasable: free holds can be released, paying ones never', () => {
  assert.equal(isReleasable({ status: 'Holder', monthlyAmount: 0 }), true);
  assert.equal(isReleasable({ status: 'Cancelled', monthlyAmount: 0 }), true);
  assert.equal(isReleasable({ status: 'Active', monthlyAmount: 25 }), false);
  assert.equal(isReleasable({ status: 'Active', monthlyAmount: 0 }), false);
  assert.equal(isReleasable({ status: 'Holder', monthlyAmount: 25 }), false);
});
