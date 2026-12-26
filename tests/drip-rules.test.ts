/**
 * Who gets which follow-up email (src/lib/drip-rules.ts). One test per
 * kind of supporter, in the order of the table Kevin went through on
 * 2026-12-26, then the cases found while checking it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NO_FACTS,
  dripLogType,
  emailKey,
  factsFromRow,
  fitsToday,
  mayEnter,
  sentKeyFromLogType,
  type Door,
  type DripFacts,
} from '../src/lib/drip-rules';

const who = (f: Partial<DripFacts> = {}): DripFacts => ({ ...NO_FACTS, ...f });
const enters = (series: string, door: Door, f: Partial<DripFacts> = {}) => mayEnter(series, who(f), door).ok;
/**
 * The emails of a series (1 is the first) a person gets, the way the
 * daily sender runs it: the first email that does not fit ends it.
 */
function gets(series: string, count: number, f: Partial<DripFacts> = {}, from = 1): number[] {
  const out: number[] = [];
  for (let n = from; n <= count; n++) {
    if (!fitsToday(series, n - 1, who(f)).ok) break;
    out.push(n);
  }
  return out;
}

const SPONSOR = { paysMonthly: true, holdsNumber: true, hasOrder: true };

// ── The rows that were already right ────────────────────────────────

test('buys a shirt, no monthly: all four emails', () => {
  assert.equal(enters('shirt_nurture', 'checkout'), true);
  assert.deepEqual(gets('shirt_nurture', 4, { hasOrder: true }), [1, 2, 3, 4]);
  // Claiming the Number changes nothing about what fits.
  assert.deepEqual(gets('shirt_nurture', 4, { hasOrder: true, holdsNumber: true }), [1, 2, 3, 4]);
});

test('buys at the booth: the same four', () => {
  assert.equal(enters('shirt_nurture_inperson', 'checkout'), true);
  assert.deepEqual(gets('shirt_nurture_inperson', 4, { hasOrder: true }), [1, 2, 3, 4]);
});

test('buys a shirt with the monthly: four emails', () => {
  // Let in whether or not the new monthly is on file yet.
  assert.equal(enters('shirt_sponsor', 'monthly'), true);
  assert.equal(enters('shirt_sponsor', 'monthly', SPONSOR), true);
  assert.deepEqual(gets('shirt_sponsor', 4, SPONSOR), [1, 2, 3, 4]);
});

test('starts monthly from a kid page: three welcome emails', () => {
  assert.equal(enters('sponsor_onboard', 'monthly', { holdsNumber: true, running: 'shirt_nurture' }), true);
  assert.deepEqual(gets('sponsor_onboard', 3, SPONSOR), [1, 2, 3]);
});

test('one-time donor: all three with no shirt, the thank-you only with one', () => {
  assert.equal(enters('donor_convert', 'donation'), true);
  assert.deepEqual(gets('donor_convert', 3), [1, 2, 3]);
  assert.equal(enters('donor_convert', 'donation', { hasOrder: true }), true);
  assert.deepEqual(gets('donor_convert', 3, { hasOrder: true }), [1]);
  assert.deepEqual(gets('donor_convert', 3, { holdsNumber: true }), [1]);
});

test('monthly donor with no kid: all three with no shirt, the first only with one', () => {
  assert.equal(enters('monthly_donor', 'monthly'), true);
  assert.deepEqual(gets('monthly_donor', 3, { paysMonthly: true }), [1, 2, 3]);
  assert.deepEqual(gets('monthly_donor', 3, { paysMonthly: true, hasOrder: true }), [1]);
  assert.deepEqual(gets('monthly_donor', 3, { paysMonthly: true, holdsNumber: true }), [1]);
});

// ── The rows that were wrong ────────────────────────────────────────

test('a sponsor who signs in after their series ended is left alone', () => {
  assert.equal(enters('shirt_nurture', 'signin', SPONSOR), false);
  assert.equal(enters('shirt_nurture', 'signin', { paysMonthly: true, holdsNumber: true }), false);
  assert.equal(mayEnter('shirt_nurture', who(SPONSOR), 'signin').why, 'pays monthly');
});

test('a sponsor whose order ships after their series ended is left alone', () => {
  assert.equal(enters('shirt_nurture', 'shipped', SPONSOR), false);
});

test('a sponsor who buys another shirt without the monthly is left alone', () => {
  assert.equal(enters('shirt_nurture', 'checkout', SPONSOR), false);
  assert.equal(enters('shirt_nurture_inperson', 'checkout', SPONSOR), false);
});

test('a sponsor already sitting in the shirt-buyer series gets none of it', () => {
  for (const n of [1, 2, 3, 4]) {
    assert.deepEqual(gets('shirt_nurture', 4, SPONSOR, n), [], `email ${n}`);
    assert.deepEqual(gets('shirt_nurture_inperson', 4, SPONSOR, n), [], `booth email ${n}`);
  }
});

test('a sponsor who gives a one-time gift is not told to get a shirt', () => {
  assert.equal(enters('donor_convert', 'donation', SPONSOR), false);
  assert.deepEqual(gets('donor_convert', 3, SPONSOR), []);
});

// ── Sponsorship ended, still holds the Number ───────────────────────
// Kevin has not ruled on what this person should get. Until he does
// they are asked for nothing.

const ENDED = { endedMonthly: true, holdsNumber: true, hasOrder: true };

test('sponsorship ended: no sponsor ask, by sign-in or by series', () => {
  assert.equal(enters('shirt_nurture', 'signin', ENDED), false);
  assert.deepEqual(gets('shirt_nurture', 4, ENDED, 3), []);
  assert.deepEqual(gets('shirt_nurture', 4, ENDED, 4), []);
  // A new shirt still gets its two "enter your Number" emails.
  assert.equal(enters('shirt_nurture', 'checkout', ENDED), true);
  assert.deepEqual(gets('shirt_nurture', 4, ENDED), [1, 2]);
});

test('sponsorship ended: the sponsor emails stop', () => {
  assert.deepEqual(gets('shirt_sponsor', 4, ENDED, 3), []);
  assert.deepEqual(gets('sponsor_onboard', 3, ENDED, 2), []);
  assert.deepEqual(gets('monthly_donor', 3, { endedMonthly: true }), []);
  assert.deepEqual(gets('donor_convert', 3, { endedMonthly: true }), [1]);
});

// ── Nobody is asked twice ───────────────────────────────────────────

test('signing in starts the sponsor emails once, for someone who never had them', () => {
  // A shirt from stock or a gift: no order under their email.
  assert.equal(enters('shirt_nurture', 'signin', { holdsNumber: true }), true);
  // Had them through an earlier sign-in.
  assert.equal(enters('shirt_nurture', 'signin', { holdsNumber: true, signInAsked: true }), false);
  // Had them, by the record of what was sent.
  assert.equal(enters('shirt_nurture', 'signin', { holdsNumber: true, sent: ['shirt_nurture:2'] }), false);
  assert.equal(enters('shirt_nurture', 'signin', { holdsNumber: true, sent: ['shirt_nurture:3'] }), false);
  // Bought the shirt: the series came with the order.
  assert.equal(enters('shirt_nurture', 'signin', { holdsNumber: true, hasOrder: true }), false);
});

test('a second shirt gets the two arrival emails, not the asks again', () => {
  const hadAll = { hasOrder: true, sent: ['shirt_nurture:0', 'shirt_nurture:1', 'shirt_nurture:2', 'shirt_nurture:3'] };
  assert.equal(enters('shirt_nurture', 'checkout', hadAll), true);
  assert.deepEqual(gets('shirt_nurture', 4, hadAll), [1, 2]);
  // The booth series carries the same asks.
  assert.deepEqual(gets('shirt_nurture_inperson', 4, hadAll), [1, 2]);
  assert.equal(emailKey('shirt_nurture_inperson', 2), emailKey('shirt_nurture', 2));
});

test('a second gift gets its thank-you, not the shirt pitch again', () => {
  const hadAll = { sent: ['donor_convert:0', 'donor_convert:1', 'donor_convert:2'] };
  assert.equal(enters('donor_convert', 'donation', hadAll), true);
  assert.deepEqual(gets('donor_convert', 3, hadAll), [1]);
});

test('a gift does not pull someone out of the series they are in', () => {
  assert.equal(enters('donor_convert', 'donation', { hasOrder: true, running: 'shirt_nurture' }), false);
  assert.equal(enters('donor_convert', 'donation', { running: 'donor_convert' }), false);
});

// ── From the records to the facts ───────────────────────────────────

test('who counts as paying monthly', () => {
  // A sponsorship row marked Active, with no Stripe row: pays outside Stripe.
  assert.equal(factsFromRow({ spons_active: true }).paysMonthly, true);
  assert.equal(factsFromRow({ sub_active: true }).paysMonthly, true);
  // An old cancelled sponsorship beside a running one: still pays.
  const both = factsFromRow({ sub_active: true, spons_cancelled: true, sub_ended: true });
  assert.deepEqual([both.paysMonthly, both.endedMonthly], [true, false]);
  // Stripe gave up (past_due) and the sponsorship row says Cancelled.
  const ended = factsFromRow({ sub_ended: true, spons_cancelled: true, holds_number: true });
  assert.deepEqual([ended.paysMonthly, ended.endedMonthly, ended.holdsNumber], [false, true, true]);
  // Nobody we know.
  assert.deepEqual(factsFromRow(undefined), NO_FACTS);
  assert.deepEqual(factsFromRow({}), NO_FACTS);
});

test('the record of what was sent reads back as the emails it stands for', () => {
  assert.equal(dripLogType('shirt_nurture', 2, 4), 'Drip · shirt_nurture · 3 of 4');
  assert.equal(sentKeyFromLogType(dripLogType('shirt_nurture', 2, 4)), 'shirt_nurture:2');
  assert.equal(sentKeyFromLogType(dripLogType('shirt_nurture_inperson', 3, 4)), 'shirt_nurture:3');
  assert.equal(sentKeyFromLogType(dripLogType('donor_convert', 0, 3)), 'donor_convert:0');
  for (const other of ['Thank You', 'Christmas 2026 first', 'Interaction · email', 'Drip', '', null, undefined]) {
    assert.equal(sentKeyFromLogType(other), null);
  }
  const facts = factsFromRow({
    sent_types: 'Drip · shirt_nurture · 3 of 4|Drip · shirt_nurture_inperson · 3 of 4|Drip · shirt_nurture · 4 of 4|Thank You',
  });
  assert.deepEqual(facts.sent.sort(), ['shirt_nurture:2', 'shirt_nurture:3']);
});
