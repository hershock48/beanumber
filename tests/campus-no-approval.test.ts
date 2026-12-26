/**
 * Nothing the campus does waits for approval.
 *
 * Kevin, 2026-12-26: "i would prefer it be automatic. i dont want to
 * be waited on like that for anything." These drive the real save,
 * student of the month and delete routes with a stand-in database,
 * push sender and mail sender, and read what they wrote.
 *
 * Pins: a campus edit is on the public field at once; the village and
 * teacher fields are saved (they used to be dropped); a campus pick is
 * the award; the campus deletes a kid nobody has, and never one whose
 * number is in use or who is in a shirt batch.
 *
 * Departures are not here on purpose. That step has never run on a
 * real kid and is still Kevin's.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { getTableColumns } from 'drizzle-orm';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require('node:module');
import { FIELD_TO_PENDING_OPTION } from '../src/lib/admin/pending-draft';
import * as schema from '../src/lib/db/schema';

type Row = Record<string, any>;

const world = {
  authed: true,
  role: 'simon' as 'admin' | 'simon' | null,
  kids: [] as Row[],
  links: [] as Row[],
  batches: [] as Array<{ snapshot: string[] }>,
  audits: [] as Row[],
  history: [] as Row[],
  pushes: [] as Row[],
  sent: [] as Array<{ to: string; subject: string }>,
};

function kid(n: number, extra: Row = {}): Row {
  return {
    id: `kid-${n}`,
    childId: `HSP/BAN-${n}`,
    shirtNumber: n,
    firstName: `Kid${n}`,
    displayName: `Kid${n} Test`,
    gradeClass: 'P1',
    nameMeaning: '',
    familyContext: '',
    loves: 'football',
    childQuote: '',
    notes: '',
    homeVillage: '',
    teacherName: '',
    teacherQuote: '',
    intakeFromCampus: '',
    studentOfMonth: false,
    studentOfMonthMonth: null,
    studentOfMonthReason: null,
    pendingSOTMMonth: null,
    pendingSOTMReason: null,
    pendingDraft: null,
    pendingFields: [],
    lastEditedBySimon: null,
    shirtAssignedAt: null,
    shirtBuyerEmail: null,
    deletionRequestedAt: null,
    ...extra,
  };
}
function reset(role: 'admin' | 'simon' | null = 'simon') {
  world.authed = true;
  world.role = role;
  world.kids = [kid(900), kid(901), kid(902, { gradeClass: 'P2' })];
  world.links = [];
  world.batches = [];
  world.audits = [];
  world.history = [];
  world.pushes = [];
  world.sent = [];
}

// ─── A stand-in for the database ─────────────────────────────────
// Reads the two conditions these routes use on the kids table: a
// column equal to a value, and a column that is not empty.

const kidColumns = getTableColumns(schema.children) as Record<string, { name: string }>;
const propOf = new Map(Object.entries(kidColumns).map(([prop, col]) => [col.name, prop]));

function readCondition(cond: unknown): { props: string[]; values: unknown[] } {
  const props: string[] = [];
  const values: unknown[] = [];
  const seen = new Set<unknown>();
  const walk = (node: any) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (typeof node.name === 'string' && node.table && propOf.has(node.name)) {
      props.push(propOf.get(node.name) as string);
      return;
    }
    if (node.constructor?.name === 'Param') {
      values.push(node.value);
      return;
    }
    if (Array.isArray(node.queryChunks)) node.queryChunks.forEach(walk);
    if (Array.isArray(node)) node.forEach(walk);
  };
  walk(cond);
  return { props, values };
}
function matching(cond: unknown): Row[] {
  if (!cond) return world.kids;
  const { props, values } = readCondition(cond);
  if (props.length === 1 && values.length === 1) return world.kids.filter(k => k[props[0]] === values[0]);
  if (props.length === 1 && values.length === 0) return world.kids.filter(k => k[props[0]] != null);
  throw new Error(`stand-in db cannot read this condition: ${JSON.stringify({ props, values })}`);
}

const fakeDb = {
  select: () => {
    let table: unknown = null;
    let cond: unknown = null;
    const q: any = {
      from: (t: unknown) => {
        table = t;
        return q;
      },
      where: (c: unknown) => {
        cond = c;
        return q;
      },
      limit: () => q,
      then: (ok: (v: unknown[]) => unknown, bad?: (e: unknown) => unknown) =>
        Promise.resolve()
          .then(() => (table === schema.sponsorships ? world.links : matching(cond).map(k => ({ ...k }))))
          .then(ok, bad),
    };
    return q;
  },
  update: () => ({
    set: (patch: Row) => ({
      where: async (cond: unknown) => {
        for (const k of matching(cond)) Object.assign(k, patch);
      },
    }),
  }),
  delete: () => ({
    where: async (cond: unknown) => {
      const gone = new Set(matching(cond));
      world.kids = world.kids.filter(k => !gone.has(k));
    },
  }),
  insert: () => ({
    values: (row: Row) => ({
      onConflictDoUpdate: async () => {
        world.history.push(row);
      },
    }),
  }),
};

const stubs: Record<string, unknown> = {
  '@/lib/auth': { verifyAdminToken: () => world.authed },
  '@/lib/admin-session': { getAdminRole: async () => world.role },
  '@/lib/db/client': { db: fakeDb },
  '@/lib/db/mutations': {
    audit: async (row: Row) => {
      world.audits.push(row);
    },
  },
  '@/lib/cycle': { listBatches: async () => world.batches },
  '@/lib/push/send': {
    resolveKidRecipientMobileUserIds: async () => ['user-1'],
    sendPush: async (p: Row) => {
      world.pushes.push(p);
    },
  },
  '@/lib/email': {
    sendEmail: async (o: { to: { email: string }; subject: string }) => {
      world.sent.push({ to: o.to.email, subject: o.subject });
      return { success: true };
    },
  },
};

const root = path.join(__dirname, '..');
const realLoad = Module._load;
const realResolve = Module._resolveFilename;
Module._load = function (this: unknown, request: string, ...rest: unknown[]) {
  if (request in stubs) return stubs[request];
  return realLoad.call(this, request, ...rest);
};
Module._resolveFilename = function (request: string, ...rest: unknown[]) {
  if (request.startsWith('@/')) request = path.join(root, 'src', request.slice(2));
  return realResolve.call(this, request, ...rest);
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { POST: save } = require('../src/app/api/admin/roster/save/route');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { POST: award } = require('../src/app/api/admin/sotm/route');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { POST: del } = require('../src/app/api/admin/roster/delete/route');
Module._resolveFilename = realResolve;
Module._load = realLoad;

async function call(handler: (req: any) => Promise<Response>, body: Row) {
  const req = new Request('https://www.beanumber.org/api/admin/x', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const res = await handler(req);
  return { status: res.status, body: (await res.json()) as Row };
}
const byNumber = (n: number) => world.kids.find(k => k.shirtNumber === n) as Row;

// ─── Profile text ────────────────────────────────────────────────

test('a campus edit is on the public field at once, with nothing left waiting', async () => {
  reset('simon');
  const res = await call(save, { shirtNumber: 900, fields: { loves: 'drawing and football', nameMeaning: 'gift' } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const k = byNumber(900);
  assert.equal(k.loves, 'drawing and football');
  assert.equal(k.nameMeaning, 'gift');
  assert.equal(k.pendingDraft, null);
  assert.deepEqual(k.pendingFields, []);
  assert.equal(k.lastEditedBySimon, null, 'the kid is not put in the review queue');
});

test('the change log keeps what the field said before and who changed it', async () => {
  reset('simon');
  await call(save, { shirtNumber: 900, fields: { loves: 'drawing' } });
  assert.equal(world.audits.length, 1);
  assert.equal(world.audits[0].actorId, 'simon');
  assert.equal(world.audits[0].before.loves, 'football');
  assert.equal(world.audits[0].after.loves, 'drawing');
});

test('the village and the teacher fields are saved, not dropped', async () => {
  reset('simon');
  const res = await call(save, {
    shirtNumber: 900,
    fields: { homeVillage: 'Opit', teacherName: 'Teacher Grace', teacherQuote: 'She helps the others read.' },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const k = byNumber(900);
  assert.equal(k.homeVillage, 'Opit');
  assert.equal(k.teacherName, 'Teacher Grace');
  assert.equal(k.teacherQuote, 'She helps the others read.');
});

test('a draft left waiting from before is dropped when the campus saves that field again', async () => {
  reset('simon');
  const k = byNumber(900);
  k.pendingDraft = { loves: 'an old draft', notes: 'another old draft' };
  k.pendingFields = [FIELD_TO_PENDING_OPTION.loves, FIELD_TO_PENDING_OPTION.notes];
  k.lastEditedBySimon = new Date('2026-08-21T00:00:00Z');
  await call(save, { shirtNumber: 900, fields: { loves: 'the newest words' } });
  assert.equal(k.loves, 'the newest words');
  assert.deepEqual(k.pendingDraft, { notes: 'another old draft' });
  assert.deepEqual(k.pendingFields, [FIELD_TO_PENDING_OPTION.notes]);
});

test('an admin edit still saves straight through', async () => {
  reset('admin');
  await call(save, { shirtNumber: 901, fields: { childQuote: 'I want to be a nurse.' } });
  assert.equal(byNumber(901).childQuote, 'I want to be a nurse.');
});

test('a note for Kevin stays a note and saves', async () => {
  reset('simon');
  await call(save, { shirtNumber: 900, fields: { intakeFromCampus: 'Family moved closer to the school.' } });
  assert.equal(byNumber(900).intakeFromCampus, 'Family moved closer to the school.');
});

test('nobody saves without the admin sign-in', async () => {
  reset('simon');
  world.authed = false;
  const res = await call(save, { shirtNumber: 900, fields: { loves: 'x' } });
  assert.equal(res.status, 401);
  assert.equal(byNumber(900).loves, 'football');
});

// ─── Student of the month ────────────────────────────────────────

test('a campus pick is the award: it shows at once and nothing waits', async () => {
  reset('simon');
  const res = await call(award, { action: 'nominate', shirtNumber: 900, reason: 'Read to the whole class.' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const k = byNumber(900);
  assert.equal(k.studentOfMonth, true);
  assert.equal(k.studentOfMonthMonth, res.body.month);
  assert.equal(k.studentOfMonthReason, 'Read to the whole class.');
  assert.equal(k.pendingSOTMMonth, null);
  assert.equal(world.history.length, 1, 'the award is kept in the history');
  assert.equal(world.pushes.length, 1, 'the app tells the kid\u2019s people');
});

test('a second pick in the same grade replaces the first, and other grades keep theirs', async () => {
  reset('simon');
  await call(award, { action: 'nominate', shirtNumber: 902, reason: 'Top of P2.' });
  await call(award, { action: 'nominate', shirtNumber: 900, reason: 'First pick.' });
  await call(award, { action: 'nominate', shirtNumber: 901, reason: 'Changed my mind.' });
  assert.equal(byNumber(900).studentOfMonthMonth, null);
  assert.equal(byNumber(900).studentOfMonth, false);
  assert.ok(byNumber(901).studentOfMonthMonth);
  assert.ok(byNumber(902).studentOfMonthMonth, 'the other grade keeps its winner');
});

test('a pick left waiting from before is cleared when the grade gets its winner', async () => {
  reset('simon');
  byNumber(901).pendingSOTMMonth = 'August 2026';
  byNumber(901).pendingSOTMReason = 'old';
  await call(award, { action: 'nominate', shirtNumber: 900, reason: 'New pick.' });
  assert.equal(byNumber(901).pendingSOTMMonth, null);
  assert.ok(byNumber(900).studentOfMonthMonth);
});

test('clearing every award at once is still Kevin\u2019s', async () => {
  reset('simon');
  await call(award, { action: 'nominate', shirtNumber: 900, reason: 'Pick.' });
  const res = await call(award, { action: 'clear' });
  assert.equal(res.status, 403);
  assert.ok(byNumber(900).studentOfMonthMonth);
  world.role = 'admin';
  const ok = await call(award, { action: 'clear' });
  assert.equal(ok.status, 200);
  assert.equal(byNumber(900).studentOfMonthMonth, null);
});

// ─── Delete ──────────────────────────────────────────────────────

test('the campus deletes a kid nobody has, the row is kept in the change log, and Kevin is told', async () => {
  reset('simon');
  const res = await call(del, { shirtNumber: 900, action: 'delete' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(byNumber(900), undefined);
  assert.equal(world.kids.length, 2, 'only that kid went');
  assert.equal(world.audits.length, 1);
  assert.equal(world.audits[0].action, 'DELETE');
  assert.equal(world.audits[0].before.childId, 'HSP/BAN-900');
  assert.equal(world.sent.length, 1);
  assert.equal(world.sent[0].to, 'Kevin@beanumber.org');
});

test('an admin delete sends no note', async () => {
  reset('admin');
  const res = await call(del, { shirtNumber: 900, action: 'delete' });
  assert.equal(res.status, 200);
  assert.equal(world.sent.length, 0);
});

test('a kid whose number somebody bought, holds or sponsors is never deleted', async () => {
  for (const setup of [
    () => (byNumber(900).shirtAssignedAt = new Date()),
    () => (byNumber(900).shirtBuyerEmail = 'buyer@example.com'),
    () => (world.links = [{ id: 'link-1' }]),
  ]) {
    for (const role of ['simon', 'admin'] as const) {
      reset(role);
      setup();
      const res = await call(del, { shirtNumber: 900, action: 'delete' });
      assert.equal(res.status, 409, `${role}: ${JSON.stringify(res.body)}`);
      assert.ok(byNumber(900), 'the kid is still there');
      assert.equal(world.audits.length, 0);
      assert.equal(world.sent.length, 0);
    }
  }
});

test('a kid in a shirt batch is never deleted, by either login', async () => {
  for (const role of ['simon', 'admin'] as const) {
    reset(role);
    world.batches = [{ snapshot: ['HSP/BAN-899', 'HSP/BAN-900'] }];
    const res = await call(del, { shirtNumber: 900, action: 'delete' });
    assert.equal(res.status, 409, JSON.stringify(res.body));
    assert.match(res.body.error, /shirt batch/);
    assert.ok(byNumber(900));
    const other = await call(del, { shirtNumber: 901, action: 'delete' });
    assert.equal(other.status, 200, 'a kid outside every batch can still go');
  }
});

test('the old request step still only asks, so an old open tab never deletes by surprise', async () => {
  reset('simon');
  const res = await call(del, { shirtNumber: 900, action: 'request' });
  assert.equal(res.status, 200);
  assert.ok(byNumber(900), 'still on the roster');
  assert.ok(byNumber(900).deletionRequestedAt);
  const undo = await call(del, { shirtNumber: 900, action: 'reject' });
  assert.equal(undo.status, 200);
  assert.equal(byNumber(900).deletionRequestedAt, null);
});

test('nobody deletes without the admin sign-in', async () => {
  reset('simon');
  world.authed = false;
  const res = await call(del, { shirtNumber: 900, action: 'delete' });
  assert.equal(res.status, 401);
  assert.equal(world.kids.length, 3);
});
