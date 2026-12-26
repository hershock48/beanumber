/**
 * The write half of a claim (src/lib/claim-number.ts).
 *
 * A shirt bought with Stay leaves a paying row with no kid on it, and
 * the claim binds that row to the number. One such row is never bound:
 * a Stay that already pays for a number this person holds. Binding it
 * to a second shirt would move one $25 a month to a different kid.
 *
 * Every number, id and date here is made up.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import type { OwnSponsorshipRow } from '../src/lib/stay-for-number';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require('node:module');

type Row = Record<string, any>;
const world = {
  childless: null as Row | null,
  ownRows: [] as OwnSponsorshipRow[],
  ownRowsThrow: false,
  /** Rows per email, for a person the app knows under two. */
  rowsByEmail: null as Record<string, OwnSponsorshipRow[]> | null,
  /** mobile_users rows the claim finds for its email. */
  appUsers: [] as Row[],
  /** The kid behind a number, where the test needs one. */
  kidOf: {} as Record<number, string>,
  bound: [] as Row[],
  created: [] as Row[],
};
function reset() {
  world.childless = null;
  world.ownRows = [];
  world.ownRowsThrow = false;
  world.rowsByEmail = null;
  world.appUsers = [];
  world.kidOf = {};
  world.bound = [];
  world.created = [];
}

const stubs: Record<string, unknown> = {
  '@/lib/db/queries': {
    findChildlessSponsorshipForEmail: async () => world.childless,
    getOwnSponsorshipRows: async (email: string) => {
      if (world.ownRowsThrow) throw new Error('the database is down');
      return world.rowsByEmail ? (world.rowsByEmail[email] ?? []) : world.ownRows;
    },
  },
  '@/lib/db/mutations': {
    bindSponsorshipToChild: async (input: Row) => {
      world.bound.push(input);
      return { sponsorCode: 'BAN-BOUND' };
    },
    createSponsorship: async (input: Row) => {
      world.created.push(input);
      return { id: 'new-holder-row', sponsorCode: input.sponsorCode };
    },
  },
  '@/lib/sponsor-codes': { generateUniqueSponsorCode: async () => 'BAN-NEW' },
  '@/lib/claim-resolve': {
    resolveShirtNumberForClaim: async (n: number) =>
      world.kidOf[n] ? { canonicalRow: { id: world.kidOf[n] } } : null,
  },
  // The follow-up patch on a new Holder row. Not what is under test.
  // And the read of mobile_users for the other email of the same person.
  '@/lib/db/client': {
    db: {
      update: () => ({ set: () => ({ where: async () => undefined }) }),
      select: () => ({ from: () => ({ where: async () => world.appUsers }) }),
    },
  },
  '@/lib/db/schema': {
    sponsorships: { id: 'id' },
    mobileUsers: { email: 'email', linkedSponsorEmail: 'linked_sponsor_email' },
  },
};

const root = path.join(__dirname, '..');
const realLoad = Module._load;
const realResolve = Module._resolveFilename;
const fresh = /[\\/]src[\\/]lib[\\/](claim-number|stay-for-kid)\.ts$/;
for (const key of Object.keys(require.cache)) if (fresh.test(key)) delete require.cache[key];
const withStubs = function (this: unknown, request: string, ...rest: unknown[]) {
  if (request in stubs) return stubs[request];
  return realLoad.call(this, request, ...rest);
};
Module._load = withStubs;
Module._resolveFilename = function (request: string, ...rest: unknown[]) {
  if (request.startsWith('@/')) request = path.join(root, 'src', request.slice(2));
  return realResolve.call(this, request, ...rest);
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { bindOrCreateHolderClaim } = require('../src/lib/claim-number') as typeof import('../src/lib/claim-number');
Module._resolveFilename = realResolve;
Module._load = realLoad;
for (const key of Object.keys(require.cache)) if (fresh.test(key)) delete require.cache[key];

const identity = (n: number) =>
  ({
    shirtNumber: n,
    childUuid: null,
    childIdLegacy: `HSP/BAN-${n}`,
    displayName: 'Testkid Two',
    firstName: 'Testkid',
    reservedForAuction: false,
    canonicalRow: { id: 'kid-two' },
  }) as any;

/** The claim asks for two modules when it runs, so the stand-ins go back in for the call. */
async function claim(n: number) {
  const warn = console.warn;
  const log = console.log;
  console.warn = () => undefined;
  console.log = () => undefined;
  Module._load = withStubs;
  try {
    return await bindOrCreateHolderClaim('buyer@example.com', identity(n), '[Test]');
  } finally {
    Module._load = realLoad;
    console.warn = warn;
    console.log = log;
  }
}

let seq = 0;
const row = (patch: Partial<OwnSponsorshipRow>): OwnSponsorshipRow => ({
  id: `claimrow-${String(++seq).padStart(3, '0')}`,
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
const holder = (n: number, claimed: string) =>
  row({
    status: 'Holder',
    claimedShirtNumber: n,
    childId: `kid-${n}`,
    childIdLegacy: `HSP/BAN-${n}`,
    sponsorshipStartDate: claimed,
  });

test('a Stay with no number yet is bound to the number being claimed', async () => {
  reset();
  const paying = stay('2025-03-03');
  world.childless = { id: paying.id, status: 'Active', sponsorCode: 'BAN-STAY' };
  world.ownRows = [paying];
  const result = await claim(750);
  assert.equal(result.via, 'bind');
  assert.equal(world.bound.length, 1);
  assert.equal(world.bound[0].sponsorshipId, paying.id);
  assert.equal(world.bound[0].claimedShirtNumber, 750);
  assert.equal(world.created.length, 0);
});

test('a Stay that already pays for a held number is left alone: the second shirt gets a Holder row', async () => {
  reset();
  const paying = stay('2025-03-03');
  world.childless = { id: paying.id, status: 'Active', sponsorCode: 'BAN-STAY' };
  world.ownRows = [paying, holder(648, '2025-03-20')];
  const result = await claim(750);
  assert.equal(result.via, 'create');
  assert.equal(world.bound.length, 0);
  assert.equal(world.created.length, 1);
  assert.equal(world.created[0].status, 'Holder');
  assert.equal(world.created[0].monthlyAmount, 0);
  assert.equal(world.created[0].claimedShirtNumber, 750);
});

test('claimed the first number the same day the Stay began: the Stay still follows the new shirt', async () => {
  reset();
  const paying = stay('2025-03-20');
  world.childless = { id: paying.id, status: 'Active', sponsorCode: 'BAN-STAY' };
  world.ownRows = [paying, holder(648, '2025-03-20')];
  const result = await claim(750);
  assert.equal(result.via, 'bind');
  assert.equal(world.created.length, 0);
});

test('after the old number is released, the Stay follows to the right number', async () => {
  reset();
  const paying = stay('2025-03-03');
  world.childless = { id: paying.id, status: 'Active', sponsorCode: 'BAN-STAY' };
  // The switch link clears the number and kid from the old hold first.
  world.ownRows = [paying, { ...holder(648, '2025-03-20'), claimedShirtNumber: null, childId: null, childIdLegacy: null }];
  const result = await claim(750);
  assert.equal(result.via, 'bind');
});

test('a failed look never blocks the bind', async () => {
  reset();
  const paying = stay('2025-03-03');
  world.childless = { id: paying.id, status: 'Active', sponsorCode: 'BAN-STAY' };
  world.ownRowsThrow = true;
  const result = await claim(750);
  assert.equal(result.via, 'bind');
  assert.equal(world.bound.length, 1);
});

test('no childless row at all: a Holder row, as before', async () => {
  reset();
  const result = await claim(750);
  assert.equal(result.via, 'create');
  assert.equal(world.created.length, 1);
});

test('a hold past the roster with a monthly of its own: the spare Stay still follows the new shirt', async () => {
  reset();
  const spare = stay('2025-03-03');
  world.childless = { id: spare.id, status: 'Active', sponsorCode: 'BAN-STAY' };
  world.kidOf = { 648: 'kid-a' };
  world.ownRows = [
    spare,
    // The number only, as a claim past the roster writes it.
    { ...holder(648, '2025-03-20'), childId: null },
    // The monthly started from that kid's page: the kid id, no number.
    row({ monthlyAmount: '25.00', childId: 'kid-a', childIdLegacy: 'HSP/BAN-036', sponsorshipStartDate: '2025-03-22' }),
  ];
  const result = await claim(750);
  assert.equal(result.via, 'bind');
  assert.equal(world.bound[0].sponsorshipId, spare.id);
  assert.equal(world.created.length, 0);
});

test('the number under the app sign-in email, the Stay under the purchase email: the Stay is left alone', async () => {
  const paying = stay('2025-03-03');
  const twoEmails = () => {
    reset();
    world.childless = { id: paying.id, status: 'Active', sponsorCode: 'BAN-STAY' };
    world.rowsByEmail = {
      'buyer@example.com': [paying],
      'signin@example.com': [holder(648, '2025-03-20')],
    };
  };

  // The app has not linked the two: the claim reads its own email only.
  twoEmails();
  assert.equal((await claim(750)).via, 'bind');

  // Linked: the number and the Stay are one person's, read together.
  twoEmails();
  world.appUsers = [{ email: 'SignIn@example.com', linked: 'buyer@example.com' }];
  const result = await claim(750);
  assert.equal(result.via, 'create');
  assert.equal(world.bound.length, 0);
  assert.equal(world.created[0].sponsorEmail, 'buyer@example.com', 'the hold is still written under the claim email');
});
