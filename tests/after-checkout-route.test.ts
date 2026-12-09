/**
 * Drives the real /api/sponsor/after-checkout handler with stand-ins for
 * the sign-in cookie, the database and Stripe, and reads who it signed
 * in. This is the route that decides whether a payer coming back from
 * Stripe gets a session with no email link, so every "no" is pinned.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require('node:module');
import crypto from 'node:crypto';

/** The key this browser was handed when it started the checkout. */
const BROWSER_KEY = 'key-held-by-the-browser-that-started-it';
const BROWSER_KEY_HASH = crypto.createHash('sha256').update(BROWSER_KEY).digest('hex');
const DAY = 24 * 60 * 60;

const world = {
  cookie: BROWSER_KEY as string | null,
  rowForSubscription: null as { sponsorEmail: string; sponsorCode: string } | null,
  viewer: null as string | null,
  session: null as Record<string, any> | null,
  retrieveThrows: false,
  knownEmails: new Set<string>(),
  onFileThrows: false,
  onFileAsked: [] as Array<{ email: string; before: Date }>,
  signedIn: [] as Array<{ email: string; code: string; maxAge?: number }>,
};
/** Started ageSeconds ago, paid paidSecondsAgo ago, by this browser. */
const paidSession = (email: string, ageSeconds = 60, paidSecondsAgo = 5) => ({
  mode: 'subscription',
  status: 'complete',
  payment_status: 'paid',
  created: Math.floor(Date.now() / 1000) - ageSeconds,
  metadata: {
    order_type: 'sponsorship',
    child_display_name: 'Naume Akello',
    claim_shirt_number: '12',
    browser_key_hash: BROWSER_KEY_HASH,
  },
  customer_details: { email },
  subscription: { id: 'sub_test_1', created: Math.floor(Date.now() / 1000) - paidSecondsAgo },
});
function reset() {
  world.cookie = BROWSER_KEY;
  world.rowForSubscription = null;
  world.viewer = null;
  world.session = null;
  world.retrieveThrows = false;
  world.knownEmails = new Set();
  world.onFileThrows = false;
  world.onFileAsked = [];
  world.signedIn = [];
}

class FakeStripe {
  checkout = {
    sessions: {
      // Like Stripe: the subscription comes back as a bare id unless the
      // caller asks for it in full. The route needs it in full to read
      // when the payment happened, so a dropped "expand" fails the tests.
      retrieve: async (_id: string, opts?: { expand?: string[] }) => {
        if (world.retrieveThrows) throw new Error('No such checkout.session');
        const s = world.session;
        if (!s || opts?.expand?.includes('subscription')) return s;
        return { ...s, subscription: s.subscription && typeof s.subscription === 'object' ? s.subscription.id : s.subscription };
      },
    },
  };
}

const stubs: Record<string, unknown> = {
  '@/lib/sponsor-session': {
    getViewerEmail: async () => world.viewer,
    setSponsorSessionCookie: async (email: string, code: string, maxAge?: number) => {
      world.signedIn.push({ email, code, maxAge });
    },
  },
  '@/lib/db/queries': {
    emailOnFileBefore: async (email: string, before: Date) => {
      world.onFileAsked.push({ email, before });
      if (world.onFileThrows) throw new Error('db down');
      return world.knownEmails.has(email);
    },
    getSponsorshipByStripeSubscriptionId: async () => world.rowForSubscription,
  },
  stripe: { default: FakeStripe, __esModule: true },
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
const { GET } = require('../src/app/api/sponsor/after-checkout/route');
Module._resolveFilename = realResolve;
Module._load = realLoad;

async function land(sessionId: string | null = 'cs_test_abc123') {
  const before = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = 'sk_test_standin';
  Module._load = stubLoad;
  try {
    const url = new URL('https://www.beanumber.org/api/sponsor/after-checkout');
    if (sessionId !== null) url.searchParams.set('session_id', sessionId);
    const res: Response = await GET({
      url: url.toString(),
      nextUrl: url,
      cookies: {
        get: (name: string) =>
          name === 'ban_sponsor_checkout' && world.cookie ? { value: world.cookie } : undefined,
      },
    });
    return {
      status: res.status,
      to: res.headers.get('location') || '',
      setCookie: res.headers.get('set-cookie') || '',
    };
  } finally {
    Module._load = realLoad;
    if (before === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = before;
  }
}

test('a brand-new payer is signed in, then shown the welcome page', async () => {
  reset();
  world.session = paidSession('New.Person@Example.com');
  const r = await land();
  // For one day, not the usual year.
  assert.deepEqual(world.signedIn, [{ email: 'new.person@example.com', code: '', maxAge: DAY }]);
  assert.ok(r.status >= 300 && r.status < 400);
  // The key is spent: the same address opened again signs nobody in.
  assert.match(r.setCookie, /ban_sponsor_checkout=;/);
  assert.match(r.setCookie, /Max-Age=0/);
  assert.equal(r.to, 'https://www.beanumber.org/sponsor/welcome?session_id=cs_test_abc123');
});

test('an email we already knew is never signed in from a typed email', async () => {
  reset();
  world.session = paidSession('holder@example.com');
  world.knownEmails.add('holder@example.com');
  const r = await land();
  assert.deepEqual(world.signedIn, []);
  assert.equal(r.to, 'https://www.beanumber.org/sponsor/welcome?session_id=cs_test_abc123');
});

test('the "did we know them" question is asked of rows from before the payment, not before the checkout was opened', async () => {
  reset();
  // Opened 20 minutes ago, paid 5 seconds ago. Whatever the real owner
  // of the email did in those 20 minutes must count as known.
  world.session = paidSession('new@example.com', 20 * 60, 5);
  await land();
  assert.equal(world.onFileAsked.length, 1);
  assert.equal(world.onFileAsked[0].before.getTime(), world.session!.subscription.created * 1000);
});

test('only the browser that started the checkout is signed in', async () => {
  // No key at all: someone who only has the address.
  reset();
  world.cookie = null;
  world.session = paidSession('new@example.com');
  let r = await land();
  assert.deepEqual(world.signedIn, []);
  assert.match(r.to, /\/sponsor\/welcome\?session_id=cs_test_abc123$/);

  // A key from some other checkout.
  reset();
  world.cookie = 'a-key-for-a-different-checkout';
  world.session = paidSession('new@example.com');
  r = await land();
  assert.deepEqual(world.signedIn, []);

  // A checkout started before this rule existed carries no hash.
  reset();
  world.session = paidSession('new@example.com');
  delete (world.session!.metadata as Record<string, string>).browser_key_hash;
  r = await land();
  assert.deepEqual(world.signedIn, []);
});

test('no payment moment to read means no sign-in', async () => {
  for (const subscription of [null, 'sub_test_1', { id: 'sub_test_1' }, { id: 'x', created: 5 }]) {
    reset();
    world.session = { ...paidSession('new@example.com'), subscription };
    await land();
    assert.deepEqual(world.signedIn, [], JSON.stringify(subscription));
  }
});

test('the sponsor code rides along when the row is already written for this payer', async () => {
  reset();
  world.session = paidSession('new@example.com');
  world.rowForSubscription = { sponsorEmail: 'New@Example.com', sponsorCode: 'BAN-TEST-9' };
  await land();
  assert.deepEqual(world.signedIn, [{ email: 'new@example.com', code: 'BAN-TEST-9', maxAge: DAY }]);

  // A row under some other email is never borrowed from.
  reset();
  world.session = paidSession('new@example.com');
  world.rowForSubscription = { sponsorEmail: 'other@example.com', sponsorCode: 'BAN-TEST-9' };
  await land();
  assert.deepEqual(world.signedIn, [{ email: 'new@example.com', code: '', maxAge: DAY }]);
});

test('someone already signed in keeps their own session', async () => {
  reset();
  world.viewer = 'someone.else@example.com';
  world.session = paidSession('new@example.com');
  await land();
  assert.deepEqual(world.signedIn, []);
});

test('unpaid, unfinished, stale and non-sponsorship checkouts sign nobody in', async () => {
  for (const change of [
    { payment_status: 'unpaid' },
    { status: 'open' },
    { mode: 'payment' },
    { metadata: { order_type: 'shirt' } },
    { created: Math.floor(Date.now() / 1000) - 45 * 60 },
    { customer_details: { email: '' } },
  ]) {
    reset();
    world.session = { ...paidSession('new@example.com'), ...change };
    const r = await land();
    assert.deepEqual(world.signedIn, [], JSON.stringify(change));
    assert.match(r.to, /\/sponsor\/welcome\?session_id=cs_test_abc123$/);
  }
});

test('a failed read signs nobody in and still shows the welcome page', async () => {
  reset();
  world.session = paidSession('new@example.com');
  world.onFileThrows = true;
  let r = await land();
  assert.deepEqual(world.signedIn, []);
  assert.match(r.to, /\/sponsor\/welcome/);

  reset();
  world.retrieveThrows = true;
  r = await land();
  assert.deepEqual(world.signedIn, []);
  assert.match(r.to, /\/sponsor\/welcome/);
});

test('a made-up or missing session id never reaches Stripe', async () => {
  for (const id of ['../../etc', 'cs_test_1?x=1', '', null]) {
    reset();
    world.session = paidSession('new@example.com');
    const r = await land(id);
    assert.deepEqual(world.signedIn, [], String(id));
    assert.equal(r.to, 'https://www.beanumber.org/sponsor/welcome');
  }
});
