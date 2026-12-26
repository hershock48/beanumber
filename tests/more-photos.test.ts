/**
 * A kid's extra photos, and the files the campus uploads next to them.
 *
 * The first half pins the plain rules in src/lib/more-photos.ts. The
 * second half drives the real upload and remove routes with a stand-in
 * database, file store and mail sender, and reads what they wrote.
 * Pins: several photos in a row all stay; the campus's photos go up at
 * once, the main photo included (nothing waits for approval); a photo
 * loses its
 * location before it is stored; a batch of report card pages sends one
 * email per person; removing one photo removes only that photo.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import sharp from 'sharp';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require('node:module');
import {
  MAX_MORE_PHOTOS,
  distinctRecipients,
  mayRemove,
  morePhotosFull,
  morePhotosNewestFirst,
  morePhotosOf,
  photoAddedAt,
  photoAddedLabel,
  withPhotoAdded,
  withoutFile,
  withoutPhoto,
} from '../src/lib/more-photos';
import { FIELD_TO_PENDING_OPTION } from '../src/lib/admin/pending-draft';
import { campusMayOpen } from '../src/lib/admin-access';
import * as schema from '../src/lib/db/schema';

const BASE = 'https://files.example.com/storage/v1/object/public/children-photos';
const at = (n: number, folder = 'more-photos') => `${BASE}/${folder}/kid-1/${1766000000000 + n}-photo.jpg`;
const MAIN = `${BASE}/profile-photos/kid-1/1765000000000-main.jpg`;

// ─── The plain rules ─────────────────────────────────────────────

test('the stored list comes back clean: https only, no repeats, never the main photo', () => {
  assert.deepEqual(morePhotosOf(undefined), []);
  assert.deepEqual(morePhotosOf('not a list'), []);
  assert.deepEqual(
    morePhotosOf([at(1), at(1), MAIN, 'http://files.example.com/a.jpg', 'javascript:alert(1)', 42, null, { url: at(2) }], MAIN),
    [at(1), at(2)]
  );
});

test('the kid page gets the newest photo first', () => {
  assert.deepEqual(morePhotosNewestFirst([at(1), at(2), at(3)]), [at(3), at(2), at(1)]);
});

test('adding a photo keeps every photo already there', () => {
  let list: string[] = [];
  for (const n of [1, 2, 3]) {
    const added = withPhotoAdded(list, at(n), MAIN);
    assert.equal(added.ok, true);
    if (added.ok) list = added.next;
  }
  assert.deepEqual(list, [at(1), at(2), at(3)]);
  // The same photo twice counts once.
  const again = withPhotoAdded(list, at(2), MAIN);
  assert.deepEqual(again, { ok: true, next: list });
});

test('a full list refuses one more', () => {
  const full = Array.from({ length: MAX_MORE_PHOTOS }, (_, i) => at(i));
  assert.equal(morePhotosFull(full), true);
  assert.deepEqual(withPhotoAdded(full, at(999)), { ok: false, reason: 'full' });
  assert.equal(morePhotosFull(full.slice(1)), false);
});

test('removing a photo removes that one photo and nothing else', () => {
  // Every photo sits in a folder with the same name. Matching on a
  // piece of the address once removed all of them together.
  const list = [at(1, 'profile-photos'), at(2, 'profile-photos'), at(3, 'profile-photos')];
  assert.deepEqual(withoutPhoto(list, at(2, 'profile-photos')), {
    next: [at(1, 'profile-photos'), at(3, 'profile-photos')],
    removed: true,
  });
  assert.deepEqual(withoutPhoto(list, 'profile'), { next: list, removed: false });
  assert.deepEqual(withoutPhoto(list, 'photo-0'), { next: list, removed: false });
});

test('removing a report card or letter matches the whole address too', () => {
  const files = [
    { url: at(1, 'report-cards'), filename: 'page-1.jpg' },
    { url: at(2, 'report-cards'), filename: 'page-2.jpg' },
  ];
  assert.deepEqual(withoutFile(files, at(1, 'report-cards')), { next: [files[1]], removed: true });
  assert.deepEqual(withoutFile(files, 'report-cards'), { next: files, removed: false });
  assert.deepEqual(withoutFile(null, at(1)), { next: [], removed: false });
});

test('the month a photo was added is read from its address', () => {
  assert.equal(photoAddedAt(at(0))?.toISOString(), new Date(1766000000000).toISOString());
  assert.equal(photoAddedLabel(at(0)), 'December 2025');
  assert.equal(photoAddedAt('https://files.example.com/old/no-time.jpg'), null);
  assert.equal(photoAddedLabel('https://files.example.com/old/no-time.jpg'), '');
});

test('one email per person, however many sponsorships they have', () => {
  const rows = [
    { sponsorEmail: 'Pat@Example.com', sponsorName: 'Pat' },
    { sponsorEmail: 'pat@example.com ', sponsorName: 'Pat again' },
    { sponsorEmail: null, sponsorName: 'No address' },
    { sponsorEmail: 'sam@example.com', sponsorName: 'Sam' },
  ];
  assert.deepEqual(
    distinctRecipients(rows).map(r => r.sponsorName),
    ['Pat', 'Sam']
  );
});

test('the campus can remove what only a sponsor sees, never the main photo', () => {
  for (const kind of ['photo', 'report_card', 'letter'] as const) {
    assert.equal(mayRemove('simon', kind), true, kind);
    assert.equal(mayRemove('admin', kind), true, kind);
    assert.equal(mayRemove(null, kind), false, kind);
  }
  assert.equal(mayRemove('simon', 'main_photo'), false);
  assert.equal(mayRemove('admin', 'main_photo'), true);
  assert.equal(mayRemove(null, 'main_photo'), false);
});

// ─── The upload and remove routes ────────────────────────────────

type Row = Record<string, any>;
const world = {
  authed: true,
  role: 'simon' as 'admin' | 'simon' | null,
  kid: null as Row | null,
  sponsors: [] as Row[],
  /** Holder rows on the kid (the read that asks for the number, not the id). */
  holders: [] as Row[],
  /** Every live row of a holder email (the read that asks for the id). */
  ownRows: [] as Row[],
  stored: [] as Array<{ kind: string; scope: string; filename: string; contentType: string; data: string }>,
  writes: [] as Row[],
  audits: 0,
  /** Rows that remember a sponsor email went out for the kid. */
  notices: [] as Row[],
  sent: [] as string[],
  /** The name each email was addressed to, in the same order. */
  sentNames: [] as string[],
};
function reset(role: 'admin' | 'simon' | null = 'simon') {
  world.authed = true;
  world.role = role;
  world.kid = {
    id: 'kid-1',
    childId: 'HSP/BAN-900',
    shirtNumber: 900,
    firstName: 'Testkid',
    displayName: 'Testkid One',
    profilePhotoUrl: MAIN,
    photoUrls: [],
    reportCardUrls: [],
    letterUrls: [],
    pendingDraft: null,
    pendingFields: [],
  };
  world.sponsors = [];
  world.holders = [];
  world.ownRows = [];
  world.stored = [];
  world.writes = [];
  world.audits = 0;
  world.notices = [];
  world.sent = [];
  world.sentNames = [];
}

/** Enough of Drizzle's query builder for these two routes. */
const fakeDb = {
  select: (fields?: Row) => {
    let table: unknown = null;
    const sponsorRows = () =>
      fields && 'id' in fields
        ? world.ownRows
        : fields && 'claimedShirtNumber' in fields
          ? world.holders
          : world.sponsors;
    const q: any = {
      from: (t: unknown) => {
        table = t;
        return q;
      },
      where: () => q,
      limit: () => q,
      then: (ok: (v: unknown[]) => unknown, bad?: (e: unknown) => unknown) =>
        Promise.resolve(
          table === schema.auditLog
            ? world.notices
            : table === schema.sponsorships
              ? sponsorRows()
              : world.kid
                ? [{ ...world.kid }]
                : []
        ).then(ok, bad),
    };
    return q;
  },
  update: () => ({
    set: (patch: Row) => ({
      where: async () => {
        world.writes.push(patch);
        Object.assign(world.kid as Row, patch);
      },
    }),
  }),
};

let fileCount = 0;
const stubs: Record<string, unknown> = {
  '@/lib/auth': { verifyAdminToken: () => world.authed },
  '@/lib/admin-session': { getAdminRole: async () => world.role },
  '@/lib/db/client': { db: fakeDb },
  '@/lib/db/mutations': {
    audit: async (row: Row) => {
      if (row.table === 'document_notice') world.notices.push(row);
      else world.audits++;
    },
  },
  '@/lib/storage': {
    uploadAttachment: async (input: { kind: string; scope: string; filename: string; contentType: string; data: string }) => {
      world.stored.push(input);
      const p = `${input.kind}/${input.scope}/${1766000000000 + ++fileCount}-${input.filename}`;
      return { path: p, publicUrl: `${BASE}/${p}` };
    },
  },
  '@/lib/email': {
    sendEmail: async (o: { to: { email: string; name?: string } }) => {
      world.sent.push(o.to.email);
      world.sentNames.push(o.to.name ?? '');
      return { success: true };
    },
  },
  '@/lib/env': { getEmailConfig: () => ({ fromEmail: 'kevin@beanumber.org' }) },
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
const { POST: upload } = require('../src/app/api/admin/roster/upload/route');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { POST: remove } = require('../src/app/api/admin/roster/photo-delete/route');
Module._resolveFilename = realResolve;
Module._load = realLoad;

async function call(handler: (req: any) => Promise<Response>, body: Row) {
  const req = new Request('https://www.beanumber.org/api/admin/roster/x', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const res = await handler(req);
  return { status: res.status, body: (await res.json()) as Row };
}

/** A phone photo: big, sideways, and carrying where it was taken. */
async function phonePhoto(): Promise<string> {
  const bytes = await sharp({ create: { width: 2400, height: 1800, channels: 3, background: '#6a8' } })
    .withExif({
      IFD0: { Make: 'Phone' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '2/1 46/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '32/1 18/1 0/1' },
    })
    .jpeg()
    .toBuffer();
  return bytes.toString('base64');
}
const photoBody = async (kind: string, filename = 'IMG_0001.JPG') => ({
  shirtNumber: 900,
  kind,
  filename,
  contentType: 'image/jpeg',
  data: await phonePhoto(),
});
const PDF = Buffer.from('%PDF-1.4 a report card').toString('base64');
const pageBody = (kind: string, filename: string, extra: Row = {}) => ({
  shirtNumber: 900,
  kind,
  filename,
  contentType: 'application/pdf',
  data: PDF,
  ...extra,
});

test('the campus login reaches the upload and remove endpoints', () => {
  assert.equal(campusMayOpen('/api/admin/roster/upload'), true);
  assert.equal(campusMayOpen('/api/admin/roster/photo-delete'), true);
});

test('nobody uploads or removes without the admin sign-in', async () => {
  reset();
  world.authed = false;
  assert.equal((await call(upload, await photoBody('photo'))).status, 401);
  assert.equal((await call(remove, { shirtNumber: 900, kind: 'photo', url: at(1) })).status, 401);
  assert.equal(world.stored.length, 0);
  assert.equal(world.writes.length, 0);
});

test('three photos from the campus in a row all stay, and go up without waiting', async () => {
  reset('simon');
  for (const name of ['a.jpg', 'b.jpg', 'c.jpg']) {
    const res = await call(upload, await photoBody('photo', name));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.pending, false);
    assert.equal(res.body.notify.skipped, true);
  }
  const kid = world.kid as Row;
  assert.equal(kid.photoUrls.length, 3);
  assert.deepEqual(
    kid.photoUrls.map((u: string) => u.split('-').pop()),
    ['a.jpg', 'b.jpg', 'c.jpg']
  );
  // The public photo did not change and nothing is waiting for review.
  assert.equal(kid.profilePhotoUrl, MAIN);
  assert.equal(kid.pendingDraft, null);
  assert.deepEqual(kid.pendingFields, []);
  assert.equal(world.sent.length, 0);
  assert.equal(world.audits, 3);
  assert.ok(world.stored.every(f => f.kind === 'more-photos' && f.scope === 'kid-1'));
});

test('a photo is stored as a plain JPEG without its location', async () => {
  reset('simon');
  const body = await photoBody('photo', 'IMG_0002.PNG');
  assert.ok((await sharp(Buffer.from(body.data, 'base64')).metadata()).exif, 'the test photo should start with phone data');
  assert.equal((await call(upload, body)).status, 200);
  const stored = world.stored[0];
  assert.equal(stored.contentType, 'image/jpeg');
  assert.equal(stored.filename, 'IMG_0002.jpg');
  const meta = await sharp(Buffer.from(stored.data, 'base64')).metadata();
  assert.equal(meta.exif, undefined);
  assert.equal(meta.format, 'jpeg');
  assert.ok((meta.width ?? 0) <= 1600 && (meta.height ?? 0) <= 1600);
});

test('a file that is not a picture is refused as a photo, and nothing is stored', async () => {
  reset('simon');
  const res = await call(upload, { ...pageBody('photo', 'notes.pdf'), contentType: 'image/jpeg' });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /not a photo we can open/);
  assert.equal(world.stored.length, 0);
  assert.equal(world.writes.length, 0);
});

test('a kid with a full set of photos refuses one more, and nothing is stored', async () => {
  reset('simon');
  (world.kid as Row).photoUrls = Array.from({ length: MAX_MORE_PHOTOS }, (_, i) => at(i));
  const res = await call(upload, await photoBody('photo'));
  assert.equal(res.status, 409);
  assert.match(res.body.error, /Remove one before adding another/);
  assert.equal(world.stored.length, 0);
  assert.equal(world.writes.length, 0);
});

test('a main photo from the campus goes live at once and the old one is kept', async () => {
  reset('simon');
  (world.kid as Row).photoUrls = [at(1)];
  const res = await call(upload, await photoBody('main_photo'));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.pending, false);
  const kid = world.kid as Row;
  assert.equal(kid.profilePhotoUrl, res.body.url);
  assert.deepEqual(kid.photoUrls, [at(1), MAIN]);
  assert.equal(kid.pendingDraft, null);
  assert.deepEqual(kid.pendingFields, []);
  assert.equal(world.stored[0].kind, 'profile-photos');
  assert.equal(world.audits, 1, 'the change is written to the change log');
});

test('a main photo left waiting from before is dropped when a new one goes up', async () => {
  reset('simon');
  const kid = world.kid as Row;
  const waiting = `${BASE}/profile-photos/kid-1/1764000000000-waiting.jpg`;
  kid.pendingDraft = { profilePhotoUrl: waiting, loves: 'an older draft' };
  kid.pendingFields = [FIELD_TO_PENDING_OPTION.profilePhotoUrl, FIELD_TO_PENDING_OPTION.loves];
  kid.lastEditedBySimon = new Date('2026-08-21T00:00:00Z');
  const res = await call(upload, await photoBody('main_photo'));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(kid.profilePhotoUrl, res.body.url);
  assert.deepEqual(kid.pendingDraft, { loves: 'an older draft' }, 'other drafts are left alone');
  assert.deepEqual(kid.pendingFields, [FIELD_TO_PENDING_OPTION.loves]);
  assert.ok(kid.lastEditedBySimon, 'still marked while another draft waits');
});

test('an admin main photo goes live and the old one is kept with the other photos', async () => {
  reset('admin');
  (world.kid as Row).photoUrls = [at(1)];
  const res = await call(upload, await photoBody('main_photo'));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.pending, false);
  const kid = world.kid as Row;
  assert.equal(kid.profilePhotoUrl, res.body.url);
  assert.deepEqual(kid.photoUrls, [at(1), MAIN]);
  assert.equal(kid.pendingDraft, null);
});

test('a report card of several pages sends one email per person, after the last page', async () => {
  reset('simon');
  world.sponsors = [
    { sponsorEmail: 'pat@example.com', sponsorName: 'Pat Sponsor' },
    { sponsorEmail: 'Pat@example.com', sponsorName: 'Pat Sponsor' },
    { sponsorEmail: 'sam@example.com', sponsorName: 'Sam Sponsor' },
  ];
  for (const name of ['page-1.pdf', 'page-2.pdf']) {
    const res = await call(upload, pageBody('report_card', name, { skipNotify: true }));
    assert.equal(res.status, 200, JSON.stringify(res.body));
  }
  assert.equal(world.sent.length, 0);
  assert.deepEqual(
    (world.kid as Row).reportCardUrls.map((f: Row) => f.filename),
    ['page-1.pdf', 'page-2.pdf']
  );
  const res = await call(upload, { shirtNumber: 900, kind: 'report_card', notifyOnly: true });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.notify, { sent: 2, failed: 0 });
  assert.deepEqual(world.sent, ['pat@example.com', 'sam@example.com']);
  // Asking for the email stored no file and changed nothing on the kid.
  assert.equal(world.stored.length, 2);
  assert.equal(world.writes.length, 2);
});

test('one report card on its own still emails, once per person', async () => {
  reset('admin');
  world.sponsors = [
    { sponsorEmail: 'pat@example.com', sponsorName: 'Pat Sponsor' },
    { sponsorEmail: 'pat@example.com', sponsorName: 'Pat Sponsor' },
  ];
  const res = await call(upload, pageBody('letter', 'letter.pdf'));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(world.sent, ['pat@example.com']);
});

// A Stay bought with the shirt that was never tied to the number: the
// person holds the kid's number on a $0 row and pays on a row with no
// kid on it. The Active look alone would never email them.
const stayRow = { id: 'stay-1', status: 'Active', monthlyAmount: '25.00', childId: null, childIdLegacy: null, claimedShirtNumber: null, sponsorshipStartDate: '2025-03-03', childRevealedAt: null, createdAt: '2025-03-03T12:00:00.000Z', sponsorName: 'Robin Stay' };
const holdRow = { id: 'hold-1', status: 'Holder', monthlyAmount: '0.00', childId: 'kid-1', childIdLegacy: 'HSP/BAN-900', claimedShirtNumber: 804, sponsorshipStartDate: '2025-03-20', childRevealedAt: null, createdAt: '2025-03-20T12:00:00.000Z', sponsorName: null };

test('a holder whose Stay pays for the number gets the report card email, once', async () => {
  reset('simon');
  world.sponsors = [{ sponsorEmail: 'pat@example.com', sponsorName: 'Pat Sponsor' }];
  world.holders = [{ sponsorEmail: 'Robin@example.com', sponsorName: null, claimedShirtNumber: 804 }];
  // The same inbox also pays for another kid under another name, and
  // that row comes back first. The email still opens with the name on
  // the Stay that pays for this number.
  const otherKid = { ...stayRow, id: 'other-1', childId: 'kid-2', childIdLegacy: 'HSP/BAN-901', sponsorName: 'Sam Household' };
  world.ownRows = [otherKid, stayRow, holdRow];
  const res = await call(upload, pageBody('report_card', 'term-2.pdf'));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.notify, { sent: 2, failed: 0 });
  assert.deepEqual(world.sent.map(e => e.toLowerCase()).sort(), ['pat@example.com', 'robin@example.com']);
  const at = world.sent.findIndex(e => e.toLowerCase() === 'robin@example.com');
  assert.equal(world.sentNames[at], 'Robin Stay');
});

test('a holder with no Stay, or a Stay from a newer shirt, gets no report card email', async () => {
  reset('simon');
  world.sponsors = [{ sponsorEmail: 'pat@example.com', sponsorName: 'Pat Sponsor' }];
  world.holders = [{ sponsorEmail: 'robin@example.com', sponsorName: null, claimedShirtNumber: 804 }];
  world.ownRows = [holdRow];
  let res = await call(upload, pageBody('report_card', 'term-2.pdf'));
  assert.deepEqual(res.body.notify, { sent: 1, failed: 0 });
  assert.deepEqual(world.sent, ['pat@example.com']);

  reset('simon');
  world.sponsors = [{ sponsorEmail: 'pat@example.com', sponsorName: 'Pat Sponsor' }];
  world.holders = [{ sponsorEmail: 'robin@example.com', sponsorName: null, claimedShirtNumber: 804 }];
  world.ownRows = [{ ...stayRow, sponsorshipStartDate: '2025-06-01' }, holdRow];
  res = await call(upload, pageBody('report_card', 'term-2.pdf'));
  assert.deepEqual(res.body.notify, { sent: 1, failed: 0 });
  assert.deepEqual(world.sent, ['pat@example.com']);
});

test('no email goes out when nothing was uploaded, and photos never send one', async () => {
  reset('simon');
  world.sponsors = [{ sponsorEmail: 'pat@example.com', sponsorName: 'Pat Sponsor' }];
  assert.equal((await call(upload, { shirtNumber: 900, kind: 'report_card', notifyOnly: true })).status, 409);
  assert.equal((await call(upload, { shirtNumber: 900, kind: 'photo', notifyOnly: true })).status, 400);
  assert.equal(world.sent.length, 0);
});

test('the campus removes one extra photo and the rest stay', async () => {
  reset('simon');
  (world.kid as Row).photoUrls = [at(1), at(2), at(3)];
  const res = await call(remove, { shirtNumber: 900, kind: 'photo', url: at(2) });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const kid = world.kid as Row;
  assert.deepEqual(kid.photoUrls, [at(1), at(3)]);
  assert.equal(kid.profilePhotoUrl, MAIN);
  assert.equal(world.audits, 1);
});

test('the campus cannot remove the main photo', async () => {
  reset('simon');
  const res = await call(remove, { shirtNumber: 900, kind: 'main_photo', url: MAIN });
  assert.equal(res.status, 403);
  assert.equal((world.kid as Row).profilePhotoUrl, MAIN);
  assert.equal(world.writes.length, 0);
});

test('an admin removing the main photo leaves every other photo in place', async () => {
  reset('admin');
  (world.kid as Row).photoUrls = [at(1, 'profile-photos'), at(2, 'profile-photos')];
  const res = await call(remove, { shirtNumber: 900, kind: 'main_photo', url: MAIN });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const kid = world.kid as Row;
  assert.equal(kid.profilePhotoUrl, null);
  assert.deepEqual(kid.photoUrls, [at(1, 'profile-photos'), at(2, 'profile-photos')]);
});

test('a file that is not on the kid changes nothing', async () => {
  reset('admin');
  (world.kid as Row).photoUrls = [at(1)];
  for (const body of [
    { shirtNumber: 900, kind: 'photo', url: at(9) },
    { shirtNumber: 900, kind: 'photo', url: 'more-photos' },
    { shirtNumber: 900, kind: 'main_photo', url: at(1) },
    { shirtNumber: 900, kind: 'report_card', url: at(1) },
  ]) {
    assert.equal((await call(remove, body)).status, 404, JSON.stringify(body));
  }
  assert.equal(world.writes.length, 0);
  assert.deepEqual((world.kid as Row).photoUrls, [at(1)]);
});

test('the campus removes a wrong report card page', async () => {
  reset('simon');
  (world.kid as Row).reportCardUrls = [
    { url: at(1, 'report-cards'), filename: 'page-1.jpg' },
    { url: at(2, 'report-cards'), filename: 'wrong-kid.jpg' },
  ];
  const res = await call(remove, { shirtNumber: 900, kind: 'report_card', url: at(2, 'report-cards') });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(
    (world.kid as Row).reportCardUrls.map((f: Row) => f.filename),
    ['page-1.jpg']
  );
});

// ─── Found on the second read, 2026-12-26 ────────────────────────

const twoSponsors = () => [
  { sponsorEmail: 'pat@example.com', sponsorName: 'Pat Sponsor' },
  { sponsorEmail: 'sam@example.com', sponsorName: 'Sam Sponsor' },
];

test('the sponsor email goes with the first page, so a batch cut off halfway has still told them', async () => {
  reset('simon');
  world.sponsors = twoSponsors();
  // The editor now sends each page with no flags. The phone drops
  // after page 1: nothing else is ever sent.
  const res = await call(upload, pageBody('report_card', 'page-1.pdf'));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(world.sent, ['pat@example.com', 'sam@example.com']);
  assert.equal(world.notices.length, 1, 'the server remembers the email went');
});

test('the pages that follow, a second try, and an old tab asking again send no second email', async () => {
  reset('simon');
  world.sponsors = twoSponsors();
  await call(upload, pageBody('report_card', 'page-1.pdf'));
  const second = await call(upload, pageBody('report_card', 'page-2.pdf'));
  assert.equal(second.body.notify.already, true);
  const letter = await call(upload, pageBody('letter', 'letter.pdf'));
  assert.equal(letter.body.notify.already, true, 'one email per kid, whatever the file');
  const oldTab = await call(upload, { shirtNumber: 900, kind: 'report_card', notifyOnly: true });
  assert.equal(oldTab.status, 200);
  assert.equal(oldTab.body.notify.already, true);
  assert.deepEqual(world.sent, ['pat@example.com', 'sam@example.com']);
  assert.equal((world.kid as Row).reportCardUrls.length, 2, 'every page is still saved');
});

test('a kid with no sponsor yet leaves nothing remembered, so the first sponsor still hears', async () => {
  reset('simon');
  await call(upload, pageBody('report_card', 'page-1.pdf'));
  assert.equal(world.notices.length, 0);
  world.sponsors = twoSponsors();
  await call(upload, pageBody('report_card', 'page-2.pdf'));
  assert.equal(world.sent.length, 2);
});

test('a photographed report card loses its location like any other photo', async () => {
  reset('simon');
  const res = await call(upload, await photoBody('report_card', 'report.JPG'));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const stored = world.stored[0];
  assert.equal(stored.kind, 'report-cards');
  assert.equal(stored.contentType, 'image/jpeg');
  const meta = await sharp(Buffer.from(stored.data, 'base64')).metadata();
  assert.equal(meta.exif, undefined, 'nothing the phone wrote is left');
  assert.ok((meta.width as number) <= 1600);
  assert.equal((world.kid as Row).reportCardUrls[0].filename, 'report.jpg');
});

test('a PDF report card is stored as it came', async () => {
  reset('simon');
  await call(upload, pageBody('report_card', 'term-2.pdf'));
  assert.equal(world.stored[0].contentType, 'application/pdf');
  assert.equal(world.stored[0].data, PDF);
});

test('removing the main photo also takes it out of the extra photos, so it cannot come back', async () => {
  reset('admin');
  (world.kid as Row).photoUrls = [MAIN, at(1)];
  const res = await call(remove, { shirtNumber: 900, kind: 'main_photo', url: MAIN });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const kid = world.kid as Row;
  assert.equal(kid.profilePhotoUrl, null);
  assert.deepEqual(kid.photoUrls, [at(1)]);
});
