/**
 * What the site writes down when a monthly ends in Stripe
 * (customer.subscription.deleted), driven for real with a stand-in
 * database. Two records say a monthly is running: the sponsorship
 * rows and the subscriptions row. Both have to close, or the person
 * still reads as paying monthly and the follow-up email rules
 * (drip-rules.ts) treat them as a sponsor for good.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require('node:module');
import { factsFromRow, fitsToday, mayEnter } from '../src/lib/drip-rules';

type Row = Record<string, unknown>;
const world = {
  sponsorships: [] as Row[],
  subscriptions: [] as Row[],
  writes: [] as { table: string; vals: Row }[],
  audits: [] as Row[],
  failSponsorshipWrite: false,
};
function reset(sponsorships: Row[], subscriptions: Row[]) {
  world.sponsorships = sponsorships;
  world.subscriptions = subscriptions;
  world.writes = [];
  world.audits = [];
  world.failSponsorshipWrite = false;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const schema = require('../src/lib/db/schema');
const nameOf = (t: unknown) =>
  t === schema.subscriptions ? 'subscriptions' : t === schema.sponsorships ? 'sponsorships' : 'other';
const rowsOf = (name: string): Row[] =>
  name === 'subscriptions' ? world.subscriptions : name === 'sponsorships' ? world.sponsorships : [];

/** Enough of Drizzle for these functions. The where clause is not read: each test holds only matching rows. */
const fakeDb = {
  select: () => {
    let name = 'other';
    const q = {
      from: (t: unknown) => {
        name = nameOf(t);
        return q;
      },
      where: () => q,
      limit: async (n: number) => rowsOf(name).slice(0, n),
      then: (ok: (v: Row[]) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(rowsOf(name)).then(ok, bad),
    };
    return q;
  },
  update: (t: unknown) => ({
    set: (vals: Row) => ({
      where: () => ({
        returning: async () => {
          const table = nameOf(t);
          if (table === 'sponsorships' && world.failSponsorshipWrite) throw new Error('db down');
          world.writes.push({ table, vals });
          return [{ ...(rowsOf(table)[0] || {}), ...vals }];
        },
      }),
    }),
  }),
  insert: () => ({
    values: async (v: Row) => {
      world.audits.push(v);
    },
  }),
};

const dbDir = path.join(__dirname, '..', 'src', 'lib', 'db') + path.sep;
const realLoad = Module._load;
Module._load = function (this: unknown, request: string, parent: { filename?: string } | undefined, ...rest: unknown[]) {
  if ((parent?.filename || '').startsWith(dbDir)) {
    if (request === './client') return { db: fakeDb };
    if (request === '../drip-facts') return { getDripFacts: async () => ({}) };
  }
  return realLoad.call(this, request, parent, ...rest);
};
// Every test file runs in one process, so an earlier file may already
// hold these two modules bound to its own stand-in database. Load
// fresh copies bound to this one, then put the earlier copies back so
// the files that run after this are not affected.
const dbFiles = ['mutations', 'webhook-bridge'].map((f) => require.resolve(`../src/lib/db/${f}`));
const earlier = dbFiles.map((f) => require.cache[f]);
for (const f of dbFiles) delete require.cache[f];
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { upsertSubscription } = require('../src/lib/db/mutations');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { mirrorSubscriptionDeleted } = require('../src/lib/db/webhook-bridge');
dbFiles.forEach((f, i) => {
  if (earlier[i]) require.cache[f] = earlier[i];
  else delete require.cache[f];
});
Module._load = realLoad;

async function quietly<T>(fn: () => Promise<T>): Promise<T> {
  const saved = { log: console.log, warn: console.warn, error: console.error };
  console.log = console.warn = console.error = () => {};
  try {
    return await fn();
  } finally {
    Object.assign(console, saved);
  }
}
const SUB = 'sub_test_1';
const statusWrites = () => world.writes.map((w) => `${w.table}:${w.vals.status}`);

test('a cancel in Stripe closes the subscription record as well as the sponsorship', async () => {
  reset(
    [{ id: 'sp1', status: 'Active', stripeSubscriptionId: SUB }],
    [{ id: 'sb1', status: 'active', stripeSubscriptionId: SUB }]
  );
  const n = await quietly(() => mirrorSubscriptionDeleted(SUB));
  assert.equal(n, 1);
  assert.deepEqual(statusWrites(), ['sponsorships:Cancelled', 'subscriptions:canceled']);
  assert.equal(world.audits.length, 2);
});

test('a monthly that ended after a failed card is closed too', async () => {
  reset(
    [{ id: 'sp1', status: 'Active', stripeSubscriptionId: SUB }],
    [{ id: 'sb1', status: 'past_due', stripeSubscriptionId: SUB }]
  );
  await quietly(() => mirrorSubscriptionDeleted(SUB));
  assert.deepEqual(statusWrites(), ['sponsorships:Cancelled', 'subscriptions:canceled']);
});

test('a monthly donor with no sponsorship row is still closed', async () => {
  reset([], [{ id: 'sb1', status: 'active', stripeSubscriptionId: SUB }]);
  const n = await quietly(() => mirrorSubscriptionDeleted(SUB));
  assert.equal(n, 0);
  assert.deepEqual(statusWrites(), ['subscriptions:canceled']);
});

test('the same cancel arriving twice changes nothing the second time', async () => {
  reset(
    [{ id: 'sp1', status: 'Cancelled', stripeSubscriptionId: SUB }],
    [{ id: 'sb1', status: 'canceled', stripeSubscriptionId: SUB }]
  );
  await quietly(() => mirrorSubscriptionDeleted(SUB));
  assert.deepEqual(world.writes, []);
  assert.deepEqual(world.audits, []);
});

test('if the sponsorship cannot be closed, the subscription record still is, and the failure is passed on', async () => {
  reset(
    [{ id: 'sp1', status: 'Active', stripeSubscriptionId: SUB }],
    [{ id: 'sb1', status: 'active', stripeSubscriptionId: SUB }]
  );
  world.failSponsorshipWrite = true;
  await assert.rejects(quietly(() => mirrorSubscriptionDeleted(SUB)), /db down/);
  assert.deepEqual(statusWrites(), ['subscriptions:canceled']);
});

test('an older "active" update that lands after the cancel does not reopen it', async () => {
  reset([], [{ id: 'sb1', status: 'canceled', stripeSubscriptionId: SUB, frequency: 'monthly' }]);
  await quietly(() => upsertSubscription({ stripeSubscriptionId: SUB, donorId: 'd1', status: 'active', amount: 25 }));
  assert.deepEqual(statusWrites(), ['subscriptions:canceled']);
});

test('an ordinary status update still goes through', async () => {
  reset([], [{ id: 'sb1', status: 'active', stripeSubscriptionId: SUB, frequency: 'monthly' }]);
  await quietly(() => upsertSubscription({ stripeSubscriptionId: SUB, donorId: 'd1', status: 'past_due', amount: 25 }));
  assert.deepEqual(statusWrites(), ['subscriptions:past_due']);
});

// What the closed record means to the email rules. drip-facts.ts reads
// "canceled" as an ended monthly; "active" as a running one.
const row = (over: Row) =>
  factsFromRow({
    running: null,
    sub_active: false,
    sub_ended: false,
    spons_active: false,
    spons_cancelled: false,
    has_order: false,
    holds_number: false,
    signin_asked: false,
    sent_types: null,
    ...over,
  } as Parameters<typeof factsFromRow>[0]);

test('once both records are closed, the person reads as ended, not as paying', () => {
  const stale = row({ sub_active: true, spons_cancelled: true, holds_number: true });
  assert.equal(stale.paysMonthly, true, 'the stale record is what made a cancelled sponsor read as paying');

  const closed = row({ sub_ended: true, spons_cancelled: true, holds_number: true });
  assert.equal(closed.paysMonthly, false);
  assert.equal(closed.endedMonthly, true);
  assert.equal(fitsToday('sponsor_onboard', 1, closed).ok, false);
  assert.equal(fitsToday('shirt_sponsor', 2, closed).ok, false);
  assert.equal(fitsToday('monthly_donor', 1, closed).ok, false);
  assert.equal(mayEnter('shirt_nurture', closed, 'signin').ok, false);
});
