/**
 * Drives the real /api/unsubscribe handlers with stand-ins for the
 * database. Two promises are pinned here:
 *
 *   - Opening the link changes nothing. A mail filter that opens every
 *     link in an email must not be able to unsubscribe anyone. Only the
 *     button on the page, or the mail app's own button, does it.
 *   - Nobody is told "Unsubscribed" unless it was written down.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require('node:module');

const world = {
  recorded: [] as string[],
  recordThrows: false,
  donor: null as { id: string; email: string; communicationOptIn: boolean | null } | null,
  optedOut: [] as string[],
};
function reset() {
  world.recorded = [];
  world.recordThrows = false;
  world.donor = { id: 'donor-1', email: 'reader@example.com', communicationOptIn: true };
  world.optedOut = [];
}

const quiet = () => {};
const stubs: Record<string, unknown> = {
  '@/lib/unsubscribes': {
    recordUnsubscribe: async (email: string) => {
      if (world.recordThrows) throw new Error('db down');
      world.recorded.push(email);
    },
  },
  '@/lib/db/queries': { getDonorByEmail: async () => world.donor },
  '@/lib/db/mutations': {
    upsertDonorByEmail: async (d: { email: string }) => {
      world.optedOut.push(d.email);
    },
  },
  '@/lib/logger': { logger: { info: quiet, warn: quiet, error: quiet, maskEmail: () => '***' } },
};

const root = path.join(__dirname, '..');
const realLoad = Module._load;
const realResolve = Module._resolveFilename;
const stubLoad = function (this: unknown, request: string, ...rest: unknown[]) {
  if (request in stubs) return stubs[request];
  return realLoad.call(this, request, ...rest);
};
process.env.UNSUBSCRIBE_SECRET = process.env.UNSUBSCRIBE_SECRET || 'test-secret-for-unsubscribe-links';
Module._load = stubLoad;
Module._resolveFilename = function (request: string, ...rest: unknown[]) {
  if (request.startsWith('@/')) request = path.join(root, 'src', request.slice(2));
  return realResolve.call(this, request, ...rest);
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { GET, POST } = require('../src/app/api/unsubscribe/route');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildUnsubscribeUrl } = require('../src/lib/unsubscribe-token');
Module._resolveFilename = realResolve;
Module._load = realLoad;

const EMAIL = 'reader@example.com';
const goodLink = (): string => buildUnsubscribeUrl(EMAIL, 'https://www.beanumber.org');
const badLink = (): string => {
  const u = new URL(goodLink());
  u.searchParams.set('token', 'not-the-real-token');
  return u.toString();
};

async function open(url: string) {
  const res: Response = await GET(new Request(url));
  return { status: res.status, html: await res.text() };
}
/** body 'page' is our button, 'mail-app' is what Gmail and Outlook send. */
async function press(url: string, body: 'page' | 'mail-app') {
  const res: Response = await POST(
    new Request(url, {
      method: 'POST',
      body: new URLSearchParams(body === 'page' ? { from_page: '1' } : { 'List-Unsubscribe': 'One-Click' }),
    })
  );
  return {
    status: res.status,
    type: res.headers.get('content-type') || '',
    text: await res.text(),
  };
}

test('opening the link only asks: nothing is recorded, nothing is switched off', async () => {
  reset();
  const r = await open(goodLink());
  assert.equal(r.status, 200);
  assert.match(r.html, /Stop our emails to reader@example\.com\?/);
  assert.match(r.html, /<form method="post" action="\/api\/unsubscribe\?email=reader%40example\.com&amp;token=[^"]+">/);
  assert.match(r.html, /<button type="submit">Unsubscribe<\/button>/);
  assert.deepEqual(world.recorded, []);
  assert.deepEqual(world.optedOut, []);
});

test('the button on the page unsubscribes and answers with a page', async () => {
  reset();
  // The form posts to the address the page printed, not one made up here.
  const page = await open(goodLink());
  const action = /action="([^"]+)"/.exec(page.html)?.[1].replace(/&amp;/g, '&') as string;
  const r = await press(`https://www.beanumber.org${action}`, 'page');
  assert.equal(r.status, 200);
  assert.match(r.type, /text\/html/);
  assert.match(r.text, /<h1>Unsubscribed\.<\/h1>/);
  assert.deepEqual(world.recorded, [EMAIL]);
  assert.deepEqual(world.optedOut, [EMAIL]);
});

test("the mail app's own Unsubscribe button still works in one press", async () => {
  reset();
  const r = await press(goodLink(), 'mail-app');
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(r.text), { success: true });
  assert.deepEqual(world.recorded, [EMAIL]);
  assert.deepEqual(world.optedOut, [EMAIL]);
});

test('someone we have no other record of is still written down', async () => {
  reset();
  world.donor = null;
  const r = await press(goodLink(), 'page');
  assert.match(r.text, /<h1>Unsubscribed\.<\/h1>/);
  assert.deepEqual(world.recorded, [EMAIL]);
});

test('a link with the wrong signature does nothing, opened or pressed', async () => {
  reset();
  const opened = await open(badLink());
  assert.equal(opened.status, 400);
  assert.ok(!opened.html.includes('<form'));
  assert.equal((await press(badLink(), 'page')).status, 400);
  assert.equal((await press(badLink(), 'mail-app')).status, 400);
  assert.deepEqual(world.recorded, []);
  assert.deepEqual(world.optedOut, []);
});

test('if it cannot be written down, nobody is told it worked', async () => {
  reset();
  world.recordThrows = true;
  const page = await press(goodLink(), 'page');
  assert.equal(page.status, 500);
  assert.match(page.text, /Something went wrong/);
  assert.ok(!page.text.includes('Unsubscribed.'));
  const app = await press(goodLink(), 'mail-app');
  assert.equal(app.status, 500);
  assert.equal(JSON.parse(app.text).success, false);
  assert.deepEqual(world.optedOut, []);
});
