/**
 * Drives the real sign-in link route (/api/sponsor/recover/callback)
 * with stand-ins for the database and the session cookie. Pins: a good
 * link signs the sponsor in and goes to the kid named inside the signed
 * token, whatever the open &n= says; a dead welcome link still lands on
 * the kid's page, signed in as nobody; a dead link with no number, or a
 * number that is not one, goes to the sign-in page.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require('node:module');

process.env.CRON_SECRET = process.env.CRON_SECRET || 'test-secret-for-recovery-tokens';

const world = { signedIn: [] as Array<{ email: string; code: string }> };
const stubs: Record<string, unknown> = {
  '@/lib/sponsor-session': {
    setSponsorSessionCookie: async (email: string, code: string) => {
      world.signedIn.push({ email, code });
    },
  },
  '@/lib/db/queries': {
    getSponsorshipEmailByCode: async (code: string) => (code === 'BAN-TEST-1' ? 'sponsor@example.com' : null),
  },
  '@/lib/db/mutations': { advanceDripOnClaim: async () => {} },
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
const { GET } = require('../src/app/api/sponsor/recover/callback/route');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { makeRecoveryToken, signedKidPageUrl } = require('../src/lib/recovery-tokens');
Module._resolveFilename = realResolve;
Module._load = realLoad;

async function open(url: string) {
  world.signedIn = [];
  const u = new URL(url);
  const req = new Request(u.toString()) as any;
  req.nextUrl = u;
  const res: Response = await GET(req);
  return { status: res.status, to: res.headers.get('location') || '' };
}
const cb = (q: string) => `https://www.beanumber.org/api/sponsor/recover/callback?${q}`;

test('the welcome link signs the sponsor in on the way to their kid', async () => {
  const r = await open(signedKidPageUrl('https://www.beanumber.org', 'BAN-TEST-1', 12) as string);
  assert.equal(r.to, 'https://www.beanumber.org/children/12?just_signed_in=1');
  assert.deepEqual(world.signedIn, [{ email: 'sponsor@example.com', code: 'BAN-TEST-1' }]);
});

test('a good token goes to its own kid, whatever the open number says', async () => {
  const t = encodeURIComponent(makeRecoveryToken('BAN-TEST-1', 12));
  const r = await open(cb(`t=${t}&n=99`));
  assert.equal(r.to, 'https://www.beanumber.org/children/12?just_signed_in=1');
});

test('a dead welcome link lands on the kid page, signed in as nobody', async () => {
  const t = encodeURIComponent(makeRecoveryToken('BAN-TEST-1', 12, -60));
  const r = await open(cb(`t=${t}&n=12`));
  assert.equal(r.to, 'https://www.beanumber.org/children/12');
  assert.deepEqual(world.signedIn, []);
});

test('a dead link with no usable number goes to the sign-in page', async () => {
  const t = encodeURIComponent(makeRecoveryToken('BAN-TEST-1', 12, -60));
  for (const q of [`t=${t}`, `t=${t}&n=//evil.example`, `t=garbage&n=12a`, 'n=0']) {
    const r = await open(cb(q));
    assert.equal(r.to, 'https://www.beanumber.org/signin?error=expired', q);
  }
  assert.deepEqual(world.signedIn, []);
});
