/**
 * The Stay rule asked about a KID (src/lib/stay-for-kid.ts).
 *
 * A kid has several pages: the page of each shirt number that points
 * at them, their roster page, and /meet. Someone who holds one of the
 * numbers and pays through a Stay is the sponsor on all of them. And a
 * person can hold the number under one email and the Stay under
 * another.
 *
 * Every number, id and date here is made up.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { numbersCoveredByStay, stayIsSpokenFor, type OwnSponsorshipRow } from '../src/lib/stay-for-number';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require('node:module');

const KID_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const KID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
/** 636 is kid A, on the roster. 648 and 804 are later numbers of kid A. 690 is kid B. */
const KID_OF: Record<number, string> = { 636: KID_A, 648: KID_A, 804: KID_A, 690: KID_B };

const world = {
  rowsByEmail: {} as Record<string, OwnSponsorshipRow[]>,
  asked: [] as string[],
};

const stubs: Record<string, unknown> = {
  '@/lib/db/queries': {
    getOwnSponsorshipRows: async (email: string) => {
      world.asked.push(email);
      return world.rowsByEmail[email] ?? [];
    },
  },
  '@/lib/claim-resolve': {
    resolveShirtNumberForClaim: async (n: number) => {
      if (n === 897) throw new Error('the lookup is down');
      return KID_OF[n] ? { canonicalRow: { id: KID_OF[n] } } : null;
    },
  },
};

// Load a fresh copy bound to these stand-ins. Another test file may
// have loaded the module with its own.
const root = path.join(__dirname, '..');
const realLoad = Module._load;
const realResolve = Module._resolveFilename;
for (const key of Object.keys(require.cache)) {
  if (/[\\/]src[\\/]lib[\\/]stay-for-kid\.ts$/.test(key)) delete require.cache[key];
}
Module._load = function (this: unknown, request: string, ...rest: unknown[]) {
  if (request in stubs) return stubs[request];
  return realLoad.call(this, request, ...rest);
};
Module._resolveFilename = function (request: string, ...rest: unknown[]) {
  if (request.startsWith('@/')) request = path.join(root, 'src', request.slice(2));
  return realResolve.call(this, request, ...rest);
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const lib = require('../src/lib/stay-for-kid') as typeof import('../src/lib/stay-for-kid');
Module._resolveFilename = realResolve;
Module._load = realLoad;
for (const key of Object.keys(require.cache)) {
  if (/[\\/]src[\\/]lib[\\/]stay-for-kid\.ts$/.test(key)) delete require.cache[key];
}
const { findStayForKid, getOwnRowsAcross, paysForKidByNumber, stayForKidInRows, withKidOfNumber } = lib;

let seq = 0;
const row = (patch: Partial<OwnSponsorshipRow>): OwnSponsorshipRow => ({
  id: `kidrow-${String(++seq).padStart(3, '0')}`,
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
const stay = (began: string) => row({ monthlyAmount: '25.00', sponsorshipStartDate: began });
const holder = (n: number, claimed: string, kid: string | null = KID_OF[n] ?? null) =>
  row({
    status: 'Holder',
    claimedShirtNumber: n,
    childId: kid,
    childIdLegacy: `HSP/BAN-${n}`,
    sponsorshipStartDate: claimed,
  });

test('the page of the number they hold: the Stay pays for it', async () => {
  const paying = stay('2025-03-03');
  const rows = [paying, holder(648, '2025-03-20')];
  const found = await stayForKidInRows(rows, { shirtNumber: 648 });
  assert.equal(found?.stay.id, paying.id);
  assert.equal(found?.shirtNumber, 648);
});

test('the kid roster page and /meet: the same person is the sponsor there too', async () => {
  const paying = stay('2025-03-03');
  const rows = [paying, holder(648, '2025-03-20')];
  // The roster page of kid A is number 636. They do not hold 636.
  const onRoster = await stayForKidInRows(rows, { recordId: KID_A, shirtNumber: 636 });
  assert.equal(onRoster?.stay.id, paying.id);
  assert.equal(onRoster?.shirtNumber, 648);
  // /meet has no number at all.
  const onMeet = await stayForKidInRows(rows, { recordId: KID_A });
  assert.equal(onMeet?.shirtNumber, 648);
});

test('another kid, or another number of the same kid with no kid id to go by: not the sponsor', async () => {
  const rows = [stay('2025-03-03'), holder(648, '2025-03-20')];
  assert.equal(await stayForKidInRows(rows, { recordId: KID_B, shirtNumber: 690 }), null);
  // A cycle number page has no children row id. It is matched by its
  // own number only, so holding 648 says nothing on the page of 804.
  assert.equal(await stayForKidInRows(rows, { recordId: null, shirtNumber: 804 }), null);
  assert.equal(await stayForKidInRows(rows, {}), null);
});

test('no Stay, or a number that cannot be looked up: not the sponsor, and no throw', async () => {
  assert.equal(await stayForKidInRows([holder(648, '2025-03-20')], { recordId: KID_A }), null);
  const rows = [stay('2025-03-03'), holder(897, '2025-03-20', null)];
  assert.equal(await stayForKidInRows(rows, { recordId: KID_A }), null);
  // The number itself still answers without the lookup.
  assert.ok(await stayForKidInRows(rows, { recordId: KID_A, shirtNumber: 897 }));
});

test('the number under one email and the Stay under another are read together', async () => {
  const paying = stay('2025-03-03');
  world.rowsByEmail = {
    'signin@example.com': [holder(648, '2025-03-20')],
    'purchase@example.com': [paying],
  };
  assert.equal(await findStayForKid('signin@example.com', { shirtNumber: 648 }), null);
  assert.equal(await findStayForKid('purchase@example.com', { shirtNumber: 648 }), null);
  const found = await findStayForKid(['Signin@Example.com ', 'purchase@example.com'], {
    recordId: KID_A,
    shirtNumber: 636,
  });
  assert.equal(found?.stay.id, paying.id);
});

test('each email is read once and each row counted once', async () => {
  const shared = holder(648, '2025-03-20');
  world.rowsByEmail = { 'a@example.com': [shared], 'b@example.com': [shared, stay('2025-03-03')] };
  world.asked = [];
  const rows = await getOwnRowsAcross(['A@example.com', 'a@example.com', '', 'b@example.com']);
  assert.deepEqual(world.asked, ['a@example.com', 'b@example.com']);
  assert.equal(rows.length, 2);
  assert.deepEqual(await getOwnRowsAcross([]), []);
});

test('a monthly that names the kid only by a number is still a monthly for that kid', async () => {
  const byNumber = row({ monthlyAmount: '25.00', claimedShirtNumber: 648, childIdLegacy: 'HSP/BAN-648' });
  assert.equal(await paysForKidByNumber([byNumber], KID_A), true);
  assert.equal(await paysForKidByNumber([byNumber], KID_B), false);
  assert.equal(await paysForKidByNumber([byNumber], null), false);
  // A $0 hold of the number is not a monthly.
  assert.equal(await paysForKidByNumber([holder(648, '2025-03-20')], KID_A), false);
  // Nor is a cancelled one, or a monthly with no number on it.
  assert.equal(await paysForKidByNumber([{ ...byNumber, status: 'Cancelled' }], KID_A), false);
  assert.equal(await paysForKidByNumber([stay('2025-03-03')], KID_A), false);
  // A number that cannot be looked up answers no.
  assert.equal(await paysForKidByNumber([{ ...byNumber, claimedShirtNumber: 897 }], KID_A), false);
});

test('a hold past the roster carries no kid id: the kid is filled in, so its own monthly is seen', async () => {
  // The claim of a number past the roster writes the number and no kid id.
  const hold = holder(648, '2025-03-20', null);
  // Going monthly from the kid page writes the kid id and no number.
  const ownMonthly = row({ monthlyAmount: '25.00', childId: KID_A, childIdLegacy: 'HSP/BAN-036', sponsorshipStartDate: '2025-03-22' });
  const spare = stay('2025-03-03');
  const stored = [hold, ownMonthly, spare];
  // As stored, the rule cannot tell the monthly is for the kid behind the number.
  assert.equal(numbersCoveredByStay(stored).get(648)?.id, spare.id);

  const filled = await withKidOfNumber(stored);
  assert.equal(filled[0].childId, KID_A);
  assert.equal(hold.childId, null, 'the stored row is not changed');
  assert.equal(numbersCoveredByStay(filled).size, 0);
  assert.equal(stayIsSpokenFor(filled, spare.id), false);

  // And through the reader every caller uses.
  world.rowsByEmail = { 'one@example.com': stored };
  assert.equal(numbersCoveredByStay(await getOwnRowsAcross('one@example.com')).size, 0);
});

test('filling the kid in does not hide a Stay that does pay for the number', async () => {
  const paying = stay('2025-03-03');
  world.rowsByEmail = { 'one@example.com': [paying, holder(648, '2025-03-20', null)] };
  const rows = await getOwnRowsAcross('one@example.com');
  assert.equal(numbersCoveredByStay(rows).get(648)?.id, paying.id);
  assert.equal(stayIsSpokenFor(rows, paying.id), true);
});

test('a number that cannot be looked up leaves the row as it is', async () => {
  const unknown = holder(897, '2025-03-20', null);
  const known = holder(648, '2025-03-20');
  const filled = await withKidOfNumber([unknown, known]);
  assert.equal(filled[0], unknown);
  assert.equal(filled[1], known);
});
