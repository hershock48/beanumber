/**
 * The sign-in form's bot check (src/lib/form-check.ts) and what the
 * "Needs you" email says (src/lib/blocked-claim-facts.ts).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkForm, makeFormToken, MAX_AGE_MS } from '../src/lib/form-check';
import { describePerson, suggestBlockedClaim, type PersonFacts } from '../src/lib/blocked-claim-facts';

const SECRET = 'test-secret';
const T0 = 1_800_000_000_000;
const token = makeFormToken(T0, SECRET) as string;
const person = { token, trap: '', acts: 6, webdriver: false };
const at = (ms: number, e: object | null = person) => {
  const r = checkForm(e as never, T0 + ms, SECRET);
  return r.ok ? 'ok' : r.reason;
};

test('a person who typed, pasted or tapped gets through', () => {
  assert.equal(at(8000), 'ok');
  assert.equal(at(2500, { ...person, acts: 1 }), 'ok');
  assert.equal(at(6 * 60 * 60 * 1000), 'ok');
});

test('a post with no page behind it is refused', () => {
  assert.equal(at(8000, null), 'no_token');
  assert.equal(at(8000, { acts: 6 }), 'no_token');
  assert.equal(at(8000, { ...person, token: 'abc.def' }), 'bad_token');
  assert.equal(at(8000, { ...person, token: `${(T0 - 5000).toString(36)}.${token.split('.')[1]}` }), 'bad_token');
  assert.equal(at(8000, { ...person, token: makeFormToken(T0, 'other') }), 'bad_token');
});

test('too fast, too old, trap filled, driven browser, nothing pressed', () => {
  assert.equal(at(300), 'too_fast');
  assert.equal(at(MAX_AGE_MS + 1), 'expired');
  assert.equal(at(8000, { ...person, trap: 'hi' }), 'trap');
  assert.equal(at(8000, { ...person, webdriver: true }), 'webdriver');
  assert.equal(at(8000, { ...person, acts: 0 }), 'no_input');
});

test('no signing secret: no token is drawn and none is asked for', () => {
  assert.equal(makeFormToken(T0, ''), null);
  assert.equal(checkForm({ acts: 3 }, T0, '').ok, true);
});

const who = (o: Partial<PersonFacts>): PersonFacts => ({
  email: 'a@example.com', orders: 0, orderedThisNumber: false, given: 0, monthly: false, ...o,
});

test('a holder with an order or a gift is never up for release', () => {
  assert.match(suggestBlockedClaim(who({}), [who({ orders: 1 })], 7), /^Don't release #7/);
  assert.match(suggestBlockedClaim(who({}), [who({ given: 30 })], 7), /^Don't release #7/);
  assert.match(suggestBlockedClaim(who({ orders: 1, orderedThisNumber: true }), [who({ orders: 1 })], 7), /Ask them both/);
});

test('nothing on file for either one asks for a photo first', () => {
  assert.match(suggestBlockedClaim(who({}), [who({})], 7), /photo of the shirt/);
  assert.match(suggestBlockedClaim(who({ given: 60 }), [who({})], 7), /Releasing it looks right/);
  assert.equal(describePerson(who({}), 7), 'no order and no gift on file');
  assert.equal(describePerson(who({ orders: 1, orderedThisNumber: true, monthly: true }), 7), 'ordered #7, sponsors monthly');
});
