/**
 * A Stay bought with a shirt that was never tied to the shirt's number.
 *
 * Pins the rule in src/lib/stay-for-number.ts: a person who claimed
 * their number and pays monthly on a row with no kid on it is the
 * paying sponsor of that number, and nobody else is.
 *
 * Every number, date and time in this file is made up. No shirt
 * carries a number in the 900s.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  holdersPaidByStay,
  isLooseStay,
  numbersCoveredByStay,
  stayForNumber,
  stayIsSpokenFor,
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
  createdAt: '2025-01-01T12:00:00.000Z',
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
    childRevealedAt: `${claimed}T15:00:00.000Z`,
    ...patch,
  });

test('a loose Stay is paying and tied to nothing', () => {
  assert.equal(isLooseStay(stay('2025-03-03')), true);
  assert.equal(isLooseStay(stay('2025-03-03', { monthlyAmount: 0 })), false);
  assert.equal(isLooseStay(stay('2025-03-03', { status: 'Holder' })), false);
  assert.equal(isLooseStay(stay('2025-03-03', { status: 'Cancelled' })), false);
  assert.equal(isLooseStay(stay('2025-03-03', { childId: 'kid-1' })), false);
  assert.equal(isLooseStay(stay('2025-03-03', { childIdLegacy: 'HSP/BAN-603' })), false);
  assert.equal(isLooseStay(stay('2025-03-03', { claimedShirtNumber: 621 })), false);
  // A blank legacy id is still blank.
  assert.equal(isLooseStay(stay('2025-03-03', { childIdLegacy: '  ' })), true);
});

test('Stay with the shirt, number claimed a week later: that number is paid for, no other', () => {
  const paying = stay('2025-03-03');
  const rows = [paying, holder(648, '2025-03-20')];
  assert.equal(stayForNumber(rows, 648)?.id, paying.id);
  // Only the number they hold. Any other page is untouched.
  assert.equal(stayForNumber(rows, 651), null);
  assert.deepEqual([...numbersCoveredByStay(rows).keys()], [648]);
});

test('claimed the same day the Stay began still counts', () => {
  const rows = [stay('2025-03-20'), holder(720, '2025-03-20')];
  assert.ok(stayForNumber(rows, 720));
});

test('a Stay bought after the number was claimed belongs to a newer shirt', () => {
  // Held #720 since February. Bought a second shirt with Stay in May
  // and has not entered its number yet. #720 is not the sponsored one.
  const rows = [holder(720, '2025-02-02'), stay('2025-05-10')];
  assert.equal(stayForNumber(rows, 720), null);
  // Once the new number is claimed, the Stay is its.
  const later = [...rows, holder(636, '2025-05-21')];
  assert.equal(stayForNumber(later, 720), null);
  assert.ok(stayForNumber(later, 636));
});

test('one Stay pays for one number: the first one claimed', () => {
  const paying = stay('2025-03-01');
  const rows = [holder(870, '2025-04-04'), paying, holder(783, '2025-03-10')];
  assert.equal(stayForNumber(rows, 783)?.id, paying.id);
  assert.equal(stayForNumber(rows, 870), null);
  assert.deepEqual([...numbersCoveredByStay(rows).keys()], [783]);
});

test('two Stays pay for two numbers, oldest to oldest', () => {
  // Both Stays began before both claims, so only the order and the
  // one-number-per-Stay rule decide who gets what.
  const first = stay('2025-03-01');
  const second = stay('2025-03-02');
  const rows = [second, first, holder(870, '2025-04-04'), holder(783, '2025-03-10')];
  assert.equal(stayForNumber(rows, 783)?.id, first.id);
  assert.equal(stayForNumber(rows, 870)?.id, second.id);
});

test('a number that already has its own monthly takes no Stay', () => {
  const spare = () => stay('2025-03-01');
  const monthly = (patch: Partial<OwnSponsorshipRow>) =>
    row({ status: 'Active', monthlyAmount: '25.00', sponsorshipStartDate: '2025-03-10', ...patch });

  // Started from the kid page, so it sits on the kid. Same kid id only.
  assert.equal(
    stayForNumber(
      [holder(657, '2025-03-10'), monthly({ childId: 'kid-657', childIdLegacy: null }), spare()],
      657
    ),
    null
  );
  // Same legacy id only.
  assert.equal(
    stayForNumber(
      [
        holder(657, '2025-03-10', { childId: null }),
        monthly({ childId: null, childIdLegacy: 'HSP/BAN-657' }),
        spare(),
      ],
      657
    ),
    null
  );
  // Or the paying row carries the number itself.
  assert.equal(stayForNumber([monthly({ claimedShirtNumber: 618 }), spare()], 618), null);
  // A monthly on a different kid changes nothing.
  assert.ok(
    stayForNumber(
      [holder(657, '2025-03-10'), monthly({ childId: 'kid-other', childIdLegacy: 'HSP/BAN-OTHER' }), spare()],
      657
    )
  );
});

test('no Stay, no number, or a cancelled Stay: nothing is covered', () => {
  assert.equal(stayForNumber([holder(648, '2025-03-20')], 648), null);
  assert.equal(stayForNumber([stay('2025-03-03')], 648), null);
  assert.equal(
    stayForNumber([stay('2025-03-03', { status: 'Cancelled' }), holder(648, '2025-03-20')], 648),
    null
  );
  assert.equal(
    stayForNumber([stay('2025-03-03'), holder(648, '2025-03-20', { status: 'Cancelled' })], 648),
    null
  );
  assert.equal(stayForNumber([], 648), null);
});

test('the claim day is the start date, then the reveal time, then the day the row was made', () => {
  // The reveal time is stamped again when a kid who left is replaced.
  // The start date is the claim day and wins: a February claim is not
  // made new by a July reveal, so a May Stay does not reach back.
  const restamped = holder(720, '2025-02-02', { childRevealedAt: '2025-07-10T15:00:00.000Z' });
  assert.equal(stayForNumber([restamped, stay('2025-05-10')], 720), null);

  // No start date: the reveal time is the claim day.
  const revealed = holder(810, '2025-03-20', { sponsorshipStartDate: null });
  assert.ok(stayForNumber([stay('2025-03-03'), revealed], 810));
  assert.equal(stayForNumber([stay('2025-03-21'), revealed], 810), null);

  // Neither: the day the row was made.
  const bare = holder(810, '2025-03-20', {
    childRevealedAt: null,
    sponsorshipStartDate: null,
    createdAt: new Date('2025-03-24T03:00:00.000Z'),
  });
  assert.ok(stayForNumber([stay('2025-03-03'), bare], 810));
  assert.equal(stayForNumber([stay('2025-03-25'), bare], 810), null);

  // A Stay with no start date uses the day its row was made.
  const undated = stay('2025-03-03', { sponsorshipStartDate: null, createdAt: '2025-04-01T00:00:00.000Z' });
  assert.equal(stayForNumber([undated, bare], 810), null);
});

test('the report card email reaches a holder whose Stay pays for the number', () => {
  const a = { sponsorEmail: 'Paying@Example.com', claimedShirtNumber: 648 };
  const b = { sponsorEmail: 'holder@example.com', claimedShirtNumber: 795 };
  const again = { sponsorEmail: 'paying@example.com', claimedShirtNumber: 648 };
  const none = { sponsorEmail: null, claimedShirtNumber: 648 };
  const rowsByEmail = new Map<string, OwnSponsorshipRow[]>([
    ['paying@example.com', [stay('2025-03-03'), holder(648, '2025-03-20')]],
    ['holder@example.com', [holder(795, '2025-03-20')]],
  ]);
  assert.deepEqual(holdersPaidByStay([a, b, again, none], rowsByEmail), [a]);
  assert.deepEqual(holdersPaidByStay([a], new Map()), []);

  // One Stay, two numbers: only the holder row of the number the Stay
  // pays for is added. The other number stays a plain hold.
  const two = new Map<string, OwnSponsorshipRow[]>([
    ['two@example.com', [stay('2025-03-01'), holder(783, '2025-03-10'), holder(870, '2025-04-04')]],
  ]);
  const later = { sponsorEmail: 'two@example.com', claimedShirtNumber: 870 };
  const first = { sponsorEmail: 'two@example.com', claimedShirtNumber: 783 };
  assert.deepEqual(holdersPaidByStay([later], two), []);
  assert.deepEqual(holdersPaidByStay([later, first], two), [first]);
});

test('a Stay that pays for a held number is spoken for, so another claim leaves it alone', () => {
  const paying = stay('2025-03-03');
  const rows = [paying, holder(648, '2025-03-20')];
  assert.equal(stayIsSpokenFor(rows, paying.id), true);
  // Asked about any other row: no.
  assert.equal(stayIsSpokenFor(rows, rows[1].id), false);
  assert.equal(stayIsSpokenFor(rows, 'no-such-row'), false);
});

test('a Stay with no number, or one whose hold was released, is free to follow the next claim', () => {
  const paying = stay('2025-03-03');
  assert.equal(stayIsSpokenFor([paying], paying.id), false);
  // The switch link clears the number from the hold before the claim.
  const released = holder(648, '2025-03-20', { claimedShirtNumber: null });
  assert.equal(stayIsSpokenFor([paying, released], paying.id), false);
  const cancelled = holder(648, '2025-03-20', { status: 'Cancelled' });
  assert.equal(stayIsSpokenFor([paying, cancelled], paying.id), false);
});

test('claimed the same day the Stay began: paid on the pages, not locked in place', () => {
  // The rows cannot tell "bought with Stay and claimed that day" from
  // "claimed an old shirt, then bought a new one with Stay". The Stay
  // has to be free to follow the new shirt in the second case.
  const paying = stay('2025-03-20');
  const rows = [paying, holder(720, '2025-03-20')];
  assert.ok(stayForNumber(rows, 720));
  assert.equal(stayIsSpokenFor(rows, paying.id), false);
});

test('two Stays: the one that pays for a number stays, the newer one is free', () => {
  const older = stay('2025-03-01');
  const newer = stay('2025-06-01');
  const rows = [newer, older, holder(783, '2025-03-10')];
  assert.equal(stayIsSpokenFor(rows, older.id), true);
  assert.equal(stayIsSpokenFor(rows, newer.id), false);
});
