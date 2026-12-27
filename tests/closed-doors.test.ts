/**
 * Three addresses that must stay shut on the live site:
 *
 *   - the app's test sign-in, which hands out a session with no password,
 *   - the retired subscription backfill, which would have started a
 *     second monthly charge for every Shirt + Stay buyer,
 *   - the link checker, which makes the server fetch pages.
 *
 * Each real handler is driven with stand-ins for what it talks to.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require('node:module');

const world = {
  admin: false,
  accounts: [] as Array<Record<string, unknown>>,
  linkChecks: [] as Array<Record<string, unknown>>,
};
function reset() {
  world.admin = false;
  world.accounts = [];
  world.linkChecks = [];
}

const quiet = () => undefined;
const stubs: Record<string, unknown> = {
  '@/lib/mobile-auth': { signMobileToken: () => ({ token: 'standin-token' }) },
  '@/lib/mobile-users': {
    findOrCreateMobileUser: async (input: Record<string, unknown>) => {
      world.accounts.push(input);
      return { user: { id: 'user-1', email: input.email }, hasSponsorships: false };
    },
  },
  '@/lib/logger': {
    logger: { warn: quiet, info: quiet, error: quiet, debug: quiet, auth: quiet, apiRequest: quiet, apiResponse: quiet },
  },
  '@/lib/auth': { verifyAdminToken: () => world.admin },
  '@/lib/tools': {
    checkLinksTool: async (input: Record<string, unknown>) => {
      world.linkChecks.push(input);
      return { success: true, data: { summary: { total: 3, healthy: 3, broken: 0 } } };
    },
  },
};

const root = path.join(__dirname, '..');
const realLoad = Module._load;
const realResolve = Module._resolveFilename;
Module._load = function (request: string, ...rest: unknown[]) {
  if (request in stubs) return stubs[request];
  return realLoad.call(this, request, ...rest);
};
Module._resolveFilename = function (request: string, ...rest: unknown[]) {
  if (request.startsWith('@/')) request = path.join(root, 'src', request.slice(2));
  return realResolve.call(this, request, ...rest);
};
/* eslint-disable @typescript-eslint/no-require-imports */
const devSignIn = require('../src/app/api/mobile/v1/auth/dev-sign-in/route');
const backfill = require('../src/app/api/admin/backfill-subscriptions/route');
const links = require('../src/app/api/health/links/route');
/* eslint-enable @typescript-eslint/no-require-imports */
Module._load = realLoad;
Module._resolveFilename = realResolve;

async function trySignIn(email: string, env: Record<string, string | undefined>) {
  const keys = ['MOBILE_DEV_AUTH', 'MOBILE_DEV_AUTH_EMAILS', 'VERCEL_ENV', 'NODE_ENV'];
  const before = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  for (const k of keys) {
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
  try {
    const res: Response = await devSignIn.POST(
      new Request('https://www.beanumber.org/api/mobile/v1/auth/dev-sign-in', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
      })
    );
    return { status: res.status, data: (await res.json()) as Record<string, unknown> };
  } finally {
    for (const k of keys) {
      if (before[k] === undefined) delete process.env[k];
      else process.env[k] = before[k];
    }
  }
}

test('app test sign-in: never answers on the live site, even switched on', async () => {
  reset();
  const blank = await trySignIn('dev-20261226@beanumber.org', { MOBILE_DEV_AUTH: '1', VERCEL_ENV: 'production' });
  assert.equal(blank.status, 404);
  const founder = await trySignIn('kevin@beanumber.org', {
    MOBILE_DEV_AUTH: '1',
    MOBILE_DEV_AUTH_EMAILS: 'kevin@beanumber.org',
    VERCEL_ENV: 'production',
  });
  assert.equal(founder.status, 404);
  assert.equal(founder.data.accessToken, undefined);
  assert.equal(world.accounts.length, 0);
});

test('app test sign-in: a production build that cannot tell where it runs stays shut', async () => {
  reset();
  const r = await trySignIn('dev-20261226@beanumber.org', { MOBILE_DEV_AUTH: '1', NODE_ENV: 'production' });
  assert.equal(r.status, 404);
  assert.equal(world.accounts.length, 0);
});

test('app test sign-in: switched off means 404 everywhere', async () => {
  reset();
  const r = await trySignIn('dev-20261226@beanumber.org', { VERCEL_ENV: 'preview' });
  assert.equal(r.status, 404);
  assert.equal(world.accounts.length, 0);
});

test('app test sign-in: off the live site a blank test account still gets in', async () => {
  reset();
  const r = await trySignIn('dev-20261226@beanumber.org', { MOBILE_DEV_AUTH: '1', VERCEL_ENV: 'preview' });
  assert.equal(r.status, 200);
  assert.equal(r.data.accessToken, 'standin-token');
  assert.equal(world.accounts.length, 1);
});

test('app test sign-in: no address is let in unless the list names it', async () => {
  reset();
  const unlisted = await trySignIn('kevin@beanumber.org', { MOBILE_DEV_AUTH: '1', VERCEL_ENV: 'preview' });
  assert.equal(unlisted.status, 404);
  assert.equal(world.accounts.length, 0);
  const listed = await trySignIn('kevin@beanumber.org', {
    MOBILE_DEV_AUTH: '1',
    MOBILE_DEV_AUTH_EMAILS: 'kevin@beanumber.org',
    VERCEL_ENV: 'preview',
  });
  assert.equal(listed.status, 200);
});

test('subscription backfill: retired, and holds no code that could charge anyone', async () => {
  const res: Response = await backfill.GET();
  assert.equal(res.status, 410);
  const source = fs.readFileSync(path.join(root, 'src/app/api/admin/backfill-subscriptions/route.ts'), 'utf8');
  // No Stripe client, no database: nothing here can charge or write.
  assert.equal(/from 'stripe'|require\('stripe'\)|subscriptions\.create|@\/lib\/db/.test(source), false);
  const webhook = fs.readFileSync(path.join(root, 'src/app/api/webhooks/stripe/route.ts'), 'utf8');
  assert.equal(webhook.includes('/api/admin/backfill-subscriptions'), false);
});

test('link checker: a stranger gets 404 and the server fetches nothing', async () => {
  reset();
  const res: Response = await links.GET(
    new Request('https://www.beanumber.org/api/health/links?baseUrl=https://elsewhere.example')
  );
  assert.equal(res.status, 404);
  assert.equal(world.linkChecks.length, 0);
});

test('link checker: an admin can run it, and it never takes the address from the caller', async () => {
  reset();
  world.admin = true;
  const res: Response = await links.GET(
    new Request('https://www.beanumber.org/api/health/links?baseUrl=https://elsewhere.example&includeApi=true')
  );
  assert.equal(res.status, 200);
  assert.equal(world.linkChecks.length, 1);
  assert.equal('baseUrl' in world.linkChecks[0], false);
  assert.equal(world.linkChecks[0].includeApi, true);
});
