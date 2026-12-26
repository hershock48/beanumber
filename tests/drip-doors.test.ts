/**
 * The doors that start a follow-up email series, driven for real with
 * a stand-in database: signing in (advanceDripOnClaim) and every
 * checkout or gift (mirrorDripFields). Each asks drip-rules.ts first.
 * Pins the case that started this: a sponsor who signs in, or buys
 * another shirt, is not put into the shirt-buyer emails.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require('node:module');
import { NO_FACTS, type DripFacts } from '../src/lib/drip-rules';

type Row = Record<string, unknown>;
const world = {
  donor: null as Row | null,
  facts: {} as Partial<DripFacts>,
  factsThrow: false,
  writes: [] as Row[],
  audits: [] as Row[],
};
function reset(donor: Row | null, facts: Partial<DripFacts> = {}) {
  world.donor = donor;
  world.facts = facts;
  world.factsThrow = false;
  world.writes = [];
  world.audits = [];
}
const person = (over: Row = {}): Row => ({
  id: 'donor_1',
  email: 'Person@Example.com',
  dripPipeline: null,
  dripStage: null,
  dripNextSend: null,
  ...over,
});

/** Enough of Drizzle for these two functions. */
const fakeDb = {
  select: () => {
    const q: Row = {
      from: () => q,
      where: () => q,
      limit: async () => (world.donor ? [world.donor] : []),
    };
    return q;
  },
  update: () => ({
    set: (vals: Row) => ({
      where: () => {
        world.writes.push(vals);
        const rows = [{ ...(world.donor || {}), ...vals }];
        return {
          returning: async () => rows,
          then: (ok: (v: Row[]) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(rows).then(ok, bad),
        };
      },
    }),
  }),
  insert: () => ({
    values: async (v: Row) => {
      world.audits.push(v);
    },
  }),
};
const fakeFacts = {
  getDripFacts: async () => {
    if (world.factsThrow) throw new Error('db down');
    return { ...NO_FACTS, ...world.facts };
  },
};

const dbDir = path.join(__dirname, '..', 'src', 'lib', 'db') + path.sep;
const realLoad = Module._load;
Module._load = function (this: unknown, request: string, parent: { filename?: string } | undefined, ...rest: unknown[]) {
  if ((parent?.filename || '').startsWith(dbDir)) {
    if (request === './client') return { db: fakeDb };
    if (request === '../drip-facts') return fakeFacts;
  }
  return realLoad.call(this, request, parent, ...rest);
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { advanceDripOnClaim } = require('../src/lib/db/mutations');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { mirrorDripFields } = require('../src/lib/db/webhook-bridge');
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
const inDays = (n: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const NEXT = new Date('2027-01-10T00:00:00Z');

// ── Signing in ──────────────────────────────────────────────────────

test('a sponsor with no series who signs in is left alone', async () => {
  reset(person(), { paysMonthly: true, holdsNumber: true });
  await quietly(() => advanceDripOnClaim('person@example.com'));
  assert.deepEqual(world.writes, []);
  assert.deepEqual(world.audits, []);
});

test('someone with a shirt from stock who signs in gets the two sponsor emails', async () => {
  reset(person(), { holdsNumber: true });
  await quietly(() => advanceDripOnClaim('person@example.com'));
  assert.equal(world.writes.length, 1);
  const w = world.writes[0];
  assert.deepEqual([w.dripPipeline, w.dripStage, w.dripNextSend], ['shirt_nurture', 2, inDays(5)]);
  assert.equal(world.audits.length, 1);
});

test('signing in a second time does not start them again', async () => {
  for (const facts of [{ signInAsked: true }, { sent: ['shirt_nurture:3'] }, { hasOrder: true }, { endedMonthly: true }]) {
    reset(person(), { holdsNumber: true, ...facts });
    await quietly(() => advanceDripOnClaim('person@example.com'));
    assert.deepEqual(world.writes, [], JSON.stringify(facts));
  }
});

test('a buyer who signs in before the second email skips to the third, as before', async () => {
  reset(person({ dripPipeline: 'shirt_nurture', dripStage: 0, dripNextSend: inDays(2) }), { hasOrder: true });
  await quietly(() => advanceDripOnClaim('person@example.com'));
  assert.equal(world.writes.length, 1);
  assert.deepEqual([world.writes[0].dripPipeline, world.writes[0].dripStage], [undefined, 2]);
});

test('if their records cannot be read at sign-in, no series is started', async () => {
  reset(person(), { holdsNumber: true });
  world.factsThrow = true;
  const out = await quietly(() => advanceDripOnClaim('person@example.com'));
  assert.equal(out, null);
  assert.deepEqual(world.writes, []);
});

// ── Checkouts and gifts ─────────────────────────────────────────────

const enrol = (dripPipeline: string) =>
  quietly(() => mirrorDripFields({ email: 'Person@Example.com', dripPipeline, dripStage: 0, dripNextSend: NEXT }));

test('a new buyer is put into the shirt-buyer series', async () => {
  reset(person());
  assert.equal(await enrol('shirt_nurture'), true);
  assert.deepEqual(
    [world.writes[0].dripPipeline, world.writes[0].dripStage, world.writes[0].dripNextSend],
    ['shirt_nurture', 0, '2027-01-10']
  );
});

test('a sponsor who buys another shirt is not', async () => {
  for (const series of ['shirt_nurture', 'shirt_nurture_inperson']) {
    reset(person(), { paysMonthly: true, holdsNumber: true, hasOrder: true });
    assert.equal(await enrol(series), false, series);
    assert.deepEqual(world.writes, []);
  }
});

test('a sponsor who gives a one-time gift is not put into the donor series', async () => {
  reset(person(), { paysMonthly: true });
  assert.equal(await enrol('donor_convert'), false);
  assert.deepEqual(world.writes, []);
});

test('a gift from someone in the middle of a series leaves that series alone', async () => {
  reset(person({ dripPipeline: 'shirt_nurture', dripStage: 1 }), { hasOrder: true, running: 'shirt_nurture' });
  assert.equal(await enrol('donor_convert'), false);
  assert.deepEqual(world.writes, []);
});

test('a first-time donor is put into the donor series', async () => {
  reset(person());
  assert.equal(await enrol('donor_convert'), true);
  assert.equal(world.writes[0].dripPipeline, 'donor_convert');
});

test('the sponsor series always start', async () => {
  for (const series of ['shirt_sponsor', 'sponsor_onboard', 'monthly_donor']) {
    reset(person({ dripPipeline: 'shirt_nurture', dripStage: 1 }), { paysMonthly: true, running: 'shirt_nurture' });
    assert.equal(await enrol(series), true, series);
    assert.equal(world.writes[0].dripPipeline, series);
  }
});

test('if their records cannot be read at checkout, the series starts and the sender checks later', async () => {
  reset(person());
  world.factsThrow = true;
  assert.equal(await enrol('shirt_nurture'), true);
  assert.equal(world.writes.length, 1);
});
