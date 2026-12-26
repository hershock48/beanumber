/**
 * A Stay bought with a shirt that was never tied to the shirt's number.
 *
 * Pins the rule in src/lib/stay-for-number.ts: a person who claimed
 * their number and pays monthly on a row with no kid on it is the
 * paying sponsor of that number, and nobody else is.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  holdersPaidByStay,
  isLooseStay,
  numbersCoveredByStay,
  stayForNumber,
  type OwnSponsorshipRow,
} from '../src/lib/stay-for-number';

let seq = 0;
const row = (patch: Partial<OwnSponsorshipRow>): OwnSponsorshipRow => ({
  id: `row-${String(++seq).padStart(3, '0')}`,
  status: 'Active',
  monthlyAmount: '0.00',
  childId: null,
  childIdLegacy: null,
  claimedShirtNumber: null,
  sponsorshipStartDate: null,
  childRevealedAt: null,
  createdAt: '2026-06-22T14:32:56.000Z',
  ...patch,
});

/** A Stay from a shirt checkout: paying, no kid, no number. */
const stay = (began: string, patch: Partial<OwnSponsorshipRow> = {}) =>
  row({ status: 'Active', monthlyAmount: '25.00', sponsorshipStartDate: began, ...patch });

/** A claimed number on a $0 Holder row. */
const holder = (n: number, claimed: string, patch: Partial<OwnSponsorshipRow> = {}) =>
  row({
    status: 'Holder',
    claimedShirtNumber: n,
    childId: `kid-${n}`,
    childIdLegacy: `HSP/BAN-${n}`,
    sponsorshipStartDate: claimed,
    childRevealedAt: `${claimed}T22:54:00.000Z`,
    ...patch,
  });

test('a loose Stay is paying and tied to nothing', () => {
  assert.equal(isLooseStay(stay('2026-06-08')), true);
  assert.equal(isLooseStay(stay('2026-06-08', { monthlyAmount: 0 })), false);
  assert.equal(isLooseStay(stay('2026-06-08', { status: 'Holder' })), false);
  assert.equal(isLooseStay(stay('2026-06-08', { status: 'Cancelled' })), false);
  assert.equal(isLooseStay(stay('2026-06-08', { childId: 'kid-1' })), false);
  assert.equal(isLooseStay(stay('2026-06-08', { childIdLegacy: 'HSP/BAN-001' })), false);
  assert.equal(isLooseStay(stay('2026-06-08', { claimedShirtNumber: 7 })), false);
  // A blank legacy id is still blank.
  assert.equal(isLooseStay(stay('2026-06-08', { childIdLegacy: '  ' })), true);
});

test('the shape that started this: Stay with the shirt, number claimed a week later', () => {
  const paying = stay('2026-06-08');
  const rows = [paying, holder(116, '2026-06-16')];
  assert.equal(stayForNumber(rows, 116)?.id, paying.id);
  // Only the number they hold. Any other page is untouched.
  assert.equal(stayForNumber(rows, 117), null);
  assert.deepEqual([...numbersCoveredByStay(rows).keys()], [116]);
});

test('claimed the same day the Stay began still counts', () => {
  const rows = [stay('2026-06-16'), holder(40, '2026-06-16')];
  assert.ok(stayForNumber(rows, 40));
});

test('a Stay bought after the number was claimed belongs to a newer shirt', () => {
  // Held #40 since May. Bought a second shirt with Stay in August and
  // has not entered its number yet. #40 is not the sponsored one.
  const rows = [holder(40, '2026-05-02'), stay('2026-08-10')];
  assert.equal(stayForNumber(rows, 40), null);
  // Once the new number is claimed, the Stay is its.
  const later = [...rows, holder(212, '2026-08-21')];
  assert.equal(stayForNumber(later, 40), null);
  assert.ok(stayForNumber(later, 212));
});

test('one Stay pays for one number: the first one claimed', () => {
  const paying = stay('2026-06-01');
  const rows = [holder(90, '2026-07-04'), paying, holder(61, '2026-06-10')];
  assert.equal(stayForNumber(rows, 61)?.id, paying.id);
  assert.equal(stayForNumber(rows, 90), null);
});

test('two Stays pay for two numbers, oldest to oldest', () => {
  const first = stay('2026-06-01');
  const second = stay('2026-07-01');
  const rows = [second, first, holder(61, '2026-06-10'), holder(90, '2026-07-04')];
  assert.equal(stayForNumber(rows, 61)?.id, first.id);
  assert.equal(stayForNumber(rows, 90)?.id, second.id);
});

test('a number that already has its own monthly takes no Stay', () => {
  // The monthly was started from the kid page, so it sits on the kid.
  const onKid = row({
    status: 'Active',
    monthlyAmount: '25.00',
    childId: 'kid-119',
    childIdLegacy: 'HSP/BAN-119',
    sponsorshipStartDate: '2026-06-14',
  });
  const spare = stay('2026-06-05');
  assert.equal(stayForNumber([holder(119, '2026-06-14'), onKid, spare], 119), null);

  // Or the paying row carries the number itself.
  const onNumber = row({
    status: 'Active',
    monthlyAmount: '25.00',
    claimedShirtNumber: 6,
    sponsorshipStartDate: '2026-05-01',
  });
  assert.equal(stayForNumber([onNumber, stay('2026-04-22')], 6), null);
});

test('no Stay, no number, or a cancelled Stay: nothing is covered', () => {
  assert.equal(stayForNumber([holder(116, '2026-06-16')], 116), null);
  assert.equal(stayForNumber([stay('2026-06-08')], 116), null);
  assert.equal(
    stayForNumber([stay('2026-06-08', { status: 'Cancelled' }), holder(116, '2026-06-16')], 116),
    null
  );
  assert.equal(
    stayForNumber([stay('2026-06-08'), holder(116, '2026-06-16', { status: 'Cancelled' })], 116),
    null
  );
  assert.equal(stayForNumber([], 116), null);
});

test('dates fall back in order: reveal day, start date, then the day the row was made', () => {
  // No reveal time and no start date on the holder row.
  const bare = holder(70, '2026-06-16', {
    childRevealedAt: null,
    sponsorshipStartDate: null,
    createdAt: new Date('2026-06-20T03:00:00.000Z'),
  });
  assert.ok(stayForNumber([stay('2026-06-08'), bare], 70));
  // A Stay with no start date uses the day its row was made.
  const undated = stay('2026-06-08', { sponsorshipStartDate: null, createdAt: '2026-07-01T00:00:00.000Z' });
  assert.equal(stayForNumber([undated, bare], 70), null);
});

test('the report card email reaches a holder whose Stay pays for the number', () => {
  const a = { sponsorEmail: 'Paying@Example.com', claimedShirtNumber: 116 };
  const b = { sponsorEmail: 'holder@example.com', claimedShirtNumber: 165 };
  const again = { sponsorEmail: 'paying@example.com', claimedShirtNumber: 116 };
  const none = { sponsorEmail: null, claimedShirtNumber: 116 };
  const rowsByEmail = new Map<string, OwnSponsorshipRow[]>([
    ['paying@example.com', [stay('2026-06-08'), holder(116, '2026-06-16')]],
    ['holder@example.com', [holder(165, '2026-06-16')]],
  ]);
  assert.deepEqual(holdersPaidByStay([a, b, again, none], rowsByEmail), [a]);
  assert.deepEqual(holdersPaidByStay([a], new Map()), []);
});
