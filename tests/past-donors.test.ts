/** Who is on the past donor list, and who must never be (2026-12-17). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  contactLine,
  findPastDonors,
  GIVES_ELSEWHERE,
  importedGiftCount,
  monthsBefore,
  nameKey,
  NOT_REACHING_OUT,
  type PastDonorInput,
  type PastSponsorshipInput,
} from '../src/lib/admin/past-donors';
import { todayInMichigan } from '../src/lib/admin/format-day';
import { campusMayOpen } from '../src/lib/admin-access';

const TODAY = '2026-12-17';
const donor = (o: Partial<PastDonorInput>): PastDonorInput => ({
  id: o.email ?? 'id', name: 'Pat Example', email: 'pat@example.com', status: 'New',
  lifetimeGiving: 100, lastGift: '2025-01-01', giftCount: 1, ...o,
});
const monthly = (o: Partial<PastSponsorshipInput>): PastSponsorshipInput => ({
  email: 'pat@example.com', name: 'Pat Example', status: 'Active', monthlyAmount: 25, changedOn: '2026-09-01', ...o,
});
const run = (d: PastDonorInput[], s: PastSponsorshipInput[] = []) => findPastDonors(d, s, [], TODAY);

test('a year without a gift puts someone on the list; a day less does not', () => {
  assert.equal(run([donor({ lastGift: '2025-12-16' })]).stopped[0].reason, 'year');
  assert.equal(run([donor({ lastGift: '2025-12-17' })]).stopped.length, 0);
});

test('an active $25 a month keeps them off it, even when payments were never recorded', () => {
  assert.equal(run([donor({})], [monthly({})]).stopped.length, 0);
  // Holding a shirt number is not a monthly gift.
  assert.equal(run([donor({})], [monthly({ status: 'Holder', monthlyAmount: 0 })]).stopped.length, 1);
});

test('the same person under two emails is judged once, by their latest gift', () => {
  const list = run([
    donor({ id: 'old', name: 'Dana Fielding', email: 'old@example.com', lastGift: '2025-11-14' }),
    donor({ id: 'new', name: 'Dana E Fielding', email: 'new@example.com', lastGift: '2026-06-29' }),
  ]);
  assert.equal(list.stopped.length, 0);
  const both = run([
    donor({ id: 'a', email: 'a@example.com', lastGift: '2023-08-11', lifetimeGiving: 1039.68 }),
    donor({ id: 'b', email: 'b@example.com', lastGift: '2023-11-19', lifetimeGiving: 1500 }),
  ]).stopped;
  assert.equal(both.length, 1);
  assert.deepEqual([both[0].id, both[0].lifetimeGiving, both[0].ids.sort()], ['b', 2539.68, ['a', 'b']]);
});

test('a sponsorship joins two donor rows that share neither name nor email', () => {
  const rows = [
    donor({ id: 'old', name: 'Chris Field', email: 'old@example.com', lastGift: '2023-11-12' }),
    donor({ id: 'new', name: 'Home Field', email: 'new@example.com', lastGift: '2026-12-16' }),
  ];
  assert.equal(run(rows).stopped.length, 1);
  assert.equal(run(rows, [monthly({ name: 'Chris Field', email: 'new@example.com' })]).stopped.length, 0);
});

test('a cancelled monthly gift counts right away, unless they gave again after', () => {
  const s = [monthly({ status: 'Cancelled' })];
  assert.equal(run([donor({ lastGift: '2026-06-09' })], s).stopped[0].reason, 'monthly');
  assert.equal(run([donor({ lastGift: '2026-11-01' })], s).stopped.length, 0);
  assert.equal(run([donor({ lastGift: '2026-06-09' })], [...s, monthly({})]).stopped.length, 0);
});

test('a regular giver who goes quiet shows after six months', () => {
  assert.equal(run([donor({ giftCount: 17, lastGift: '2026-03-02' })]).stopped[0].reason, 'regular');
  assert.equal(run([donor({ giftCount: 5, lastGift: '2026-03-02' })]).stopped.length, 0);
});

test('marks move a person off the list and stay where they can be undone', () => {
  const list = run([
    donor({ id: '1', name: 'Ann One', email: '1@e.com', status: GIVES_ELSEWHERE, lastGift: '2026-11-26' }),
    donor({ id: '2', name: 'Bob Two', email: '2@e.com', status: NOT_REACHING_OUT }),
  ]);
  assert.deepEqual([list.stopped.length, list.elsewhere[0].id, list.notReachingOut[0].id], [0, '1', '2']);
});

test('people with no gift, no name or a placeholder name are not mixed up', () => {
  assert.equal(run([donor({ lastGift: null })]).stopped.length, 0);
  assert.equal(nameKey('Anonymous Donor'), null);
  assert.equal(nameKey('Cher'), null);
  assert.equal(nameKey('Robert Sample MD'), nameKey('robert  sample'));
  const list = run([
    donor({ id: '1', name: 'Anonymous', email: '1@e.com' }),
    donor({ id: '2', name: 'Anonymous', email: '2@e.com' }),
  ]);
  assert.equal(list.stopped.length, 2);
});

test('last contact is the latest one, found by donor or by email', () => {
  const [p] = findPastDonors([donor({ id: 'x' })], [], [
    { donorId: 'x', email: null, at: '2026-01-05', logged: 'first' },
    { donorId: null, email: 'PAT@example.com', at: '2026-12-17', logged: '[outbound] Thank you — Hi Pat' },
    { donorId: 'other', email: 'other@example.com', at: '2026-12-18', logged: 'not them' },
  ], TODAY).stopped;
  assert.deepEqual(p.lastContact, { at: '2026-12-17', line: 'You reached out: Thank you' });
});

test('contact lines say who reached out, and never repeat themselves', () => {
  assert.equal(contactLine('[outbound] Reached out'), 'You reached out');
  assert.equal(contactLine('[inbound] Called about the trip'), 'You heard from them: Called about the trip');
  assert.equal(contactLine(''), 'You reached out');
});

test('helpers: imported counts, month ends, the Michigan day, and the campus login stays out', () => {
  assert.equal(importedGiftCount('Imported from Donorbox on 2026-05-30.\n21 donations totaling $1,099.77 via Donorbox.'), 21);
  assert.equal(importedGiftCount('Plus 33 earlier Donorbox gifts totaling $1,838.16'), 33);
  assert.equal(importedGiftCount(null), 0);
  assert.equal(monthsBefore('2026-08-31', 6), '2026-02-28');
  assert.equal(monthsBefore('2026-03-15', 12), '2025-03-15');
  assert.equal(todayInMichigan(new Date('2026-12-18T02:00:00Z')), '2026-12-17');
  assert.equal(campusMayOpen('/admin/donors/past'), false);
  assert.equal(campusMayOpen('/api/admin/donor/abc/outreach'), false);
});
