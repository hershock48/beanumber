/**
 * Drives the real daily follow-up email job (/api/cron/drip) with a
 * stand-in database and mail sender, and reads what it sent and what it
 * wrote back. Pins: a failed send keeps the person on the same email for
 * tomorrow; nothing goes out without a signed unsubscribe link; every
 * email carries the link in the footer, the plain-text copy and the
 * header; unsubscribed people are taken out, not emailed; an email that
 * no longer fits the person (drip-rules.ts) is not sent and ends the
 * series; every sent email is written down.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require('node:module');
import { NO_FACTS, type DripFacts } from '../src/lib/drip-rules';

type Sent = { to: string; html: string; text?: string; headers?: Record<string, string> };
const world = {
  due: [] as Array<Record<string, any>>,
  sendOk: true,
  sent: [] as Sent[],
  writes: [] as Array<Record<string, any>>,
  unsubscribed: new Set<string>(),
  unsubscribedThrows: false,
  // What the records say about each person, by lowercased email.
  facts: {} as Record<string, Partial<DripFacts>>,
  factsThrow: false,
  logged: [] as Array<Record<string, any>>,
  logThrows: false,
};
const TODAY = new Date().toISOString().split('T')[0];
const plusDays = (n: number) => {
  const d = new Date(TODAY + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().split('T')[0];
};
function reset() {
  world.due = [
    {
      id: 'donor_1',
      email: 'Buyer@Example.com',
      name: 'Pat Buyer',
      pipeline: 'shirt_nurture',
      dripStage: 0,
      dripChildName: '',
      dripShirtNumber: '',
      dripMarketLocation: '',
    },
  ];
  world.sendOk = true;
  world.sent = [];
  world.writes = [];
  world.unsubscribed = new Set();
  world.unsubscribedThrows = false;
  world.facts = {};
  world.factsThrow = false;
  world.logged = [];
  world.logThrows = false;
  process.env.UNSUBSCRIBE_SECRET = 'test-secret-for-unsubscribe-links';
}

/** Enough of Drizzle's query builder for this route. */
function query(rows: () => unknown[]) {
  const q: any = {
    from: () => q,
    where: () => q,
    orderBy: () => q,
    limit: () => q,
    then: (ok: (v: unknown[]) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(rows()).then(ok, bad),
  };
  return q;
}
let selectCount = 0;
const fakeDb = {
  // First select of a run is the due list; later ones are the Printful lookups.
  select: () => query(() => (selectCount++ === 0 ? world.due : [])),
  update: () => ({
    set: (vals: Record<string, any>) => ({
      where: async () => {
        world.writes.push(vals);
      },
    }),
  }),
};

const stubs: Record<string, unknown> = {
  '@/lib/db/client': { db: fakeDb },
  '@/lib/email': {
    sendEmail: async (o: { to: { email: string }; html: string; text?: string; headers?: Record<string, string> }) => {
      world.sent.push({ to: o.to.email, html: o.html, text: o.text, headers: o.headers });
      return world.sendOk ? { success: true } : { success: false, error: 'provider said no' };
    },
    stripHtml: (h: string) => h.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(),
  },
  '@/lib/env': { getEmailConfig: () => ({ fromEmail: 'kevin@beanumber.org' }) },
  '@/lib/unsubscribes': {
    emailsThatUnsubscribed: async () => {
      if (world.unsubscribedThrows) throw new Error('db down');
      return world.unsubscribed;
    },
  },
  '@/lib/drip-facts': {
    getDripFacts: async (email: string) => {
      if (world.factsThrow) throw new Error('db down');
      return { ...NO_FACTS, ...(world.facts[email.toLowerCase()] || {}) };
    },
  },
  '@/lib/db/webhook-bridge': {
    mirrorCommunication: async (row: Record<string, any>) => {
      if (world.logThrows) throw new Error('db down');
      world.logged.push(row);
    },
  },
};

const root = path.join(__dirname, '..');
const realLoad = Module._load;
const realResolve = Module._resolveFilename;
const stubLoad = function (this: unknown, request: string, ...rest: unknown[]) {
  if (request in stubs) return stubs[request];
  return realLoad.call(this, request, ...rest);
};
Module._load = stubLoad;
Module._resolveFilename = function (request: string, ...rest: unknown[]) {
  if (request.startsWith('@/')) request = path.join(root, 'src', request.slice(2));
  return realResolve.call(this, request, ...rest);
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { GET } = require('../src/app/api/cron/drip/route');
Module._resolveFilename = realResolve;
Module._load = realLoad;

async function run() {
  selectCount = 0;
  const savedSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'cron-test';
  const quiet = { log: console.log, warn: console.warn, error: console.error };
  console.log = console.warn = console.error = () => {};
  try {
    const url = 'https://www.beanumber.org/api/cron/drip';
    const req = new Request(url, { headers: { authorization: 'Bearer cron-test' } }) as any;
    req.nextUrl = new URL(url);
    const res: Response = await GET(req);
    return { status: res.status, body: await res.json() };
  } finally {
    Object.assign(console, quiet);
    if (savedSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = savedSecret;
  }
}

test('a sent email carries the link three ways and moves the person on', async () => {
  reset();
  const r = await run();
  assert.equal(r.status, 200);
  assert.equal(world.sent.length, 1);
  const m = world.sent[0];
  assert.match(m.html, /<a href="https:\/\/www\.beanumber\.org\/api\/unsubscribe\?email=buyer%40example\.com&amp;token=[^"]+"[^>]*>Unsubscribe<\/a>/);
  assert.match(m.text || '', /\n\nUnsubscribe: https:\/\/www\.beanumber\.org\/api\/unsubscribe\?email=buyer%40example\.com&token=\S+$/);
  assert.match(m.headers?.['List-Unsubscribe'] || '', /^<https:\/\/www\.beanumber\.org\/api\/unsubscribe\?[^>]+>$/);
  assert.equal(m.headers?.['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.deepEqual(
    world.writes.map(w => ({ dripStage: w.dripStage, dripNextSend: w.dripNextSend })),
    [{ dripStage: 1, dripNextSend: plusDays(6) }]
  );
});

test('a failed send keeps them on the same email, tried tomorrow', async () => {
  reset();
  world.sendOk = false;
  await run();
  assert.equal(world.sent.length, 1);
  assert.deepEqual(
    world.writes.map(w => ({ dripStage: w.dripStage, dripNextSend: w.dripNextSend })),
    [{ dripStage: 0, dripNextSend: plusDays(1) }]
  );
});

test('with no way to sign unsubscribe links, nothing is sent and nothing moves', async () => {
  reset();
  const saved = { u: process.env.UNSUBSCRIBE_SECRET, a: process.env.ADMIN_API_TOKEN };
  delete process.env.UNSUBSCRIBE_SECRET;
  delete process.env.ADMIN_API_TOKEN;
  try {
    const r = await run();
    assert.equal(r.status, 500);
    assert.equal(r.body.success, false);
    assert.deepEqual(world.sent, []);
    assert.deepEqual(world.writes, []);
  } finally {
    if (saved.u !== undefined) process.env.UNSUBSCRIBE_SECRET = saved.u;
    if (saved.a !== undefined) process.env.ADMIN_API_TOKEN = saved.a;
  }
});

test('someone who unsubscribed is taken out of the sequence and not emailed', async () => {
  reset();
  world.unsubscribed = new Set(['buyer@example.com']);
  const r = await run();
  assert.equal(r.status, 200);
  assert.deepEqual(world.sent, []);
  assert.equal(world.writes.length, 1);
  assert.equal(world.writes[0].dripPipeline, null);
  assert.equal(world.writes[0].dripNextSend, null);
});

test('if the unsubscribe list cannot be read, nobody is emailed that day', async () => {
  reset();
  world.unsubscribedThrows = true;
  const r = await run();
  assert.equal(r.status, 500);
  assert.deepEqual(world.sent, []);
  assert.deepEqual(world.writes, []);
});

// ── The email has to fit the person (drip-rules.ts) ─────────────────

test('a sponsor sitting in the shirt-buyer series is not emailed, and the series ends', async () => {
  for (const dripStage of [0, 1, 2, 3]) {
    reset();
    world.due[0].dripStage = dripStage;
    world.facts['buyer@example.com'] = { paysMonthly: true, holdsNumber: true };
    const r = await run();
    assert.equal(r.status, 200);
    assert.deepEqual(world.sent, [], `email ${dripStage + 1}`);
    assert.deepEqual(world.logged, []);
    assert.equal(world.writes.length, 1);
    assert.equal(world.writes[0].dripPipeline, null);
    assert.equal(world.writes[0].dripNextSend, null);
    assert.equal(r.body.results[0].status, 'ended: pays monthly');
  }
});

test('a donor who has a shirt gets the thank-you, then nothing', async () => {
  reset();
  world.due[0].pipeline = 'donor_convert';
  world.facts['buyer@example.com'] = { hasOrder: true };
  await run();
  assert.equal(world.sent.length, 1);
  assert.doesNotMatch(world.sent[0].html, /GET A SHIRT/);

  reset();
  world.due[0].pipeline = 'donor_convert';
  world.due[0].dripStage = 1;
  world.facts['buyer@example.com'] = { hasOrder: true };
  const r = await run();
  assert.deepEqual(world.sent, []);
  assert.equal(world.writes[0].dripPipeline, null);
  assert.equal(r.body.results[0].status, 'ended: has a shirt');
});

test('a donor with no shirt still gets the shirt email', async () => {
  reset();
  world.due[0].pipeline = 'donor_convert';
  world.due[0].dripStage = 1;
  await run();
  assert.equal(world.sent.length, 1);
  assert.match(world.sent[0].html, /GET A SHIRT/);
});

test('a sponsor still gets the sponsor emails', async () => {
  reset();
  world.due[0].pipeline = 'sponsor_onboard';
  world.facts['buyer@example.com'] = { paysMonthly: true, holdsNumber: true };
  await run();
  assert.equal(world.sent.length, 1);
  assert.deepEqual(
    world.writes.map(w => ({ dripStage: w.dripStage, dripNextSend: w.dripNextSend })),
    [{ dripStage: 1, dripNextSend: plusDays(3) }]
  );
});

test('an ask already sent to them is not sent again', async () => {
  reset();
  world.due[0].dripStage = 2;
  world.facts['buyer@example.com'] = { hasOrder: true, sent: ['shirt_nurture:2', 'shirt_nurture:3'] };
  const r = await run();
  assert.deepEqual(world.sent, []);
  assert.equal(world.writes[0].dripPipeline, null);
  assert.equal(r.body.results[0].status, 'ended: already sent');
});

test('if a person\'s records cannot be read, they wait a day', async () => {
  reset();
  world.factsThrow = true;
  const r = await run();
  assert.equal(r.status, 200);
  assert.deepEqual(world.sent, []);
  assert.deepEqual(
    world.writes.map(w => ({ dripStage: w.dripStage, dripNextSend: w.dripNextSend })),
    [{ dripStage: 0, dripNextSend: plusDays(1) }]
  );
  assert.equal(r.body.results[0].status, 'records unavailable');
});

test('every sent email is written down, and a failed one is not', async () => {
  reset();
  await run();
  assert.deepEqual(world.logged, [
    {
      recipientEmail: 'Buyer@Example.com',
      subject: 'Your kid is waiting.',
      status: 'Sent',
      emailType: 'Drip · shirt_nurture · 1 of 4',
    },
  ]);

  reset();
  world.sendOk = false;
  await run();
  assert.deepEqual(world.logged, []);
});

test('a record that cannot be written does not undo the send', async () => {
  reset();
  world.logThrows = true;
  const r = await run();
  assert.equal(world.sent.length, 1);
  assert.equal(r.body.results[0].status, 'sent');
  assert.deepEqual(
    world.writes.map(w => ({ dripStage: w.dripStage, dripNextSend: w.dripNextSend })),
    [{ dripStage: 1, dripNextSend: plusDays(6) }]
  );
});
