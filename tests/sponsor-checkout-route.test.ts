/**
 * Drives the real /api/create-sponsor-checkout handler with stand-ins
 * for the three things it talks to (the sign-in cookie, the database,
 * Stripe), and reads what it would have sent to Stripe.
 *
 * Why here and not on a preview deploy: preview builds carry no
 * DATABASE_URL on purpose, so this route cannot run there.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { browserStartedCheckout } from '../src/lib/sponsor-checkout-guard';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require('node:module');

// ── Stand-ins ────────────────────────────────────────────────────────
const KID_A = '11111111-1111-4111-8111-111111111111';
const KID_B = '22222222-2222-4222-8222-222222222222';
// Numbers 12 and 70 are both kid A (70 is one shirt's own page); 30 is kid B.
const NUMBERS: Record<number, { id: string; childId: string; name: string }> = {
  12: { id: KID_A, childId: 'HSP/BAN-012', name: 'Naume Akello' },
  70: { id: KID_A, childId: 'HSP/BAN-012', name: 'Naume Akello' },
  30: { id: KID_B, childId: 'HSP/BAN-030', name: 'Isaiah Okot' },
};

const world = {
  sessionEmail: null as string | null,
  payingRow: null as { status: string; monthlyAmount: string } | null,
  recordLookThrows: false,
  ownsNumber: new Set<number>(),
  /** Every live row of the signed-in email, as the Stay rule reads them. */
  ownRows: [] as Array<Record<string, any>>,
  ownRowsLooks: 0,
  customers: [] as string[],
  liveSubs: {} as Record<string, Array<Record<string, string>>>,
  created: [] as Array<Record<string, any>>,
  lookedUpEmails: [] as string[],
};
function reset() {
  world.sessionEmail = null;
  world.payingRow = null;
  world.recordLookThrows = false;
  world.ownsNumber = new Set();
  world.ownRows = [];
  world.ownRowsLooks = 0;
  world.customers = [];
  world.liveSubs = {};
  world.created = [];
  world.lookedUpEmails = [];
}

class FakeStripe {
  customers = {
    list: async ({ email }: { email: string }) => {
      world.lookedUpEmails.push(email);
      return { data: world.customers.map(id => ({ id })) };
    },
  };
  subscriptions = {
    list: async ({ customer }: { customer: string }) => ({
      data: (world.liveSubs[customer] || []).map(metadata => ({ metadata })),
    }),
  };
  checkout = {
    sessions: {
      create: async (config: Record<string, any>) => {
        world.created.push(config);
        return { id: 'cs_test_1', url: 'https://stripe.test/pay' };
      },
    },
  };
}

const stubs: Record<string, unknown> = {
  '@/lib/sponsor-session': { getViewerEmail: async () => world.sessionEmail },
  '@/lib/claim-resolve': {
    resolveShirtNumberForClaim: async (n: number) => {
      const kid = NUMBERS[n];
      if (!kid) return null;
      return {
        shirtNumber: n,
        displayName: kid.name,
        firstName: kid.name.split(' ')[0],
        childIdLegacy: kid.childId,
        reservedForAuction: false,
        canonicalRow: { id: kid.id, childId: kid.childId },
      };
    },
  },
  '@/lib/db/queries': {
    findSponsorshipForEmailAndChild: async (email: string) => {
      world.lookedUpEmails.push(email);
      if (world.recordLookThrows) throw new Error('invalid input syntax for type uuid');
      return world.payingRow;
    },
    findSponsorshipForEmailAndClaimedNumber: async (_email: string, n: number) =>
      world.ownsNumber.has(n) ? { id: 'row' } : null,
    getOwnSponsorshipRows: async () => {
      world.ownRowsLooks++;
      return world.ownRows;
    },
  },
  stripe: { default: FakeStripe, __esModule: true },
};

// Load the route with the stand-ins in place, then put the loader back
// so no other test file sees them. '@/x' means 'src/x', as in the app.
const root = path.join(__dirname, '..');
// A fresh copy of the Stay lookup, bound to the stand-ins above.
// Another test file may have loaded it with its own.
for (const key of Object.keys(require.cache)) {
  if (/[\\/]src[\\/]lib[\\/]stay-for-kid\.ts$/.test(key)) delete require.cache[key];
}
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
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { POST } = require('../src/app/api/create-sponsor-checkout/route');
Module._resolveFilename = realResolve;
for (const key of Object.keys(require.cache)) {
  if (/[\\/]src[\\/]lib[\\/]stay-for-kid\.ts$/.test(key)) delete require.cache[key];
}

async function start(body: Record<string, unknown>) {
  // The handler asks for 'stripe' when it is called, so the stand-in
  // loader is swapped in for the length of the call only.
  const before = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = 'sk_test_standin';
  Module._load = function (request: string, ...rest: unknown[]) {
    if (request in stubs) return stubs[request];
    return realLoad.call(this, request, ...rest);
  };
  try {
    const res: Response = await POST({
      json: async () => body,
      headers: new Headers({ origin: 'https://www.beanumber.org' }),
    });
    return {
      status: res.status,
      data: (await res.json()) as Record<string, any>,
      sent: world.created[0],
      setCookie: res.headers.get('set-cookie') || '',
    };
  } finally {
    Module._load = realLoad;
    if (before === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = before;
  }
}
Module._load = realLoad;

const kidA = { childRecordId: KID_A, childId: 'HSP/BAN-012', childDisplayName: 'Naume Akello' };

test('no sign-in and no number: turned away to the shop, nothing sent to Stripe', async () => {
  reset();
  const r = await start(kidA);
  assert.equal(r.status, 401);
  assert.equal(r.data.redirect, '/shirts');
  assert.equal(world.created.length, 0);
});

test('signed-out payer on a kid page: claims the number, backs out to that page, no lookups by email', async () => {
  reset();
  const r = await start({ ...kidA, shirtNumber: 12, returnPath: '/children/12', email: 'someone@example.com' });
  assert.equal(r.status, 200);
  assert.equal(r.sent.metadata.claim_shirt_number, '12');
  assert.equal(r.sent.metadata.page_shirt_number, '');
  assert.equal(r.sent.cancel_url, 'https://www.beanumber.org/children/12');
  assert.match(r.sent.success_url, /\/api\/sponsor\/after-checkout\?session_id=/);
  // The checkout carries only the hash of a key this browser is handed
  // in a cookie the page's own scripts cannot read.
  assert.match(r.sent.metadata.browser_key_hash, /^[0-9a-f]{64}$/);
  assert.match(r.setCookie, /ban_sponsor_checkout=[A-Za-z0-9_-]{40,};/);
  assert.match(r.setCookie, /HttpOnly/i);
  assert.match(r.setCookie, /Path=\/api\/sponsor\/after-checkout/);
  assert.ok(!r.setCookie.includes(r.sent.metadata.browser_key_hash));
  // The two halves belong together: the way back from Stripe accepts
  // this browser's cookie against this checkout, and no other.
  const handed = /ban_sponsor_checkout=([A-Za-z0-9_-]+);/.exec(r.setCookie)?.[1] || '';
  assert.equal(browserStartedCheckout(handed, r.sent.metadata), true);
  assert.equal(browserStartedCheckout(handed + 'x', r.sent.metadata), false);
  // A typed email is never looked up: the reply must not say who sponsors whom.
  assert.deepEqual(world.lookedUpEmails, []);
});

test('signed-out payer: the kid comes from the number, not from what the browser sent', async () => {
  reset();
  const r = await start({ childRecordId: KID_B, childId: 'HSP/BAN-030', childDisplayName: 'Someone Else', shirtNumber: 12 });
  assert.equal(r.sent.metadata.child_record_id, KID_A);
  assert.equal(r.sent.metadata.child_display_name, 'Naume Akello');
});

test('signed-in holder on a roster number: claims nothing, links and returns to their page', async () => {
  reset();
  world.sessionEmail = 'holder@example.com';
  const r = await start({ ...kidA, pageNumber: 12 });
  assert.equal(r.status, 200);
  assert.equal(r.sent.metadata.claim_shirt_number, '');
  assert.equal(r.sent.metadata.page_shirt_number, '12');
  assert.equal(r.sent.cancel_url, 'https://www.beanumber.org/children/12');
  assert.equal(r.sent.customer_email, 'holder@example.com');
});

test('signed-in holder of a number above the roster: their own page is linked', async () => {
  reset();
  world.sessionEmail = 'holder@example.com';
  world.ownsNumber.add(70);
  const r = await start({ ...kidA, pageNumber: 70 });
  assert.equal(r.sent.metadata.page_shirt_number, '70');
  assert.equal(r.sent.cancel_url, 'https://www.beanumber.org/children/70');
});

test('signed-in visitor on a number above the roster they do not hold: returns there, but no "your page" link', async () => {
  reset();
  world.sessionEmail = 'visitor@example.com';
  const r = await start({ ...kidA, pageNumber: 70 });
  assert.equal(r.status, 200);
  assert.equal(r.sent.metadata.page_shirt_number, '');
  assert.equal(r.sent.metadata.claim_shirt_number, '');
  assert.equal(r.sent.cancel_url, 'https://www.beanumber.org/children/70');
});

test('a page number that belongs to another kid is ignored', async () => {
  reset();
  world.sessionEmail = 'holder@example.com';
  const r = await start({ ...kidA, pageNumber: 30 });
  assert.equal(r.sent.metadata.page_shirt_number, '');
  assert.equal(r.sent.cancel_url, 'https://www.beanumber.org/shirts');
  assert.equal(r.sent.metadata.child_record_id, KID_A);
});

test('a page number that does not exist is ignored', async () => {
  reset();
  world.sessionEmail = 'holder@example.com';
  const r = await start({ ...kidA, pageNumber: 9999 });
  assert.equal(r.status, 200);
  assert.equal(r.sent.metadata.page_shirt_number, '');
});

test('already paying for this kid in our records: refused, nothing sent to Stripe', async () => {
  reset();
  world.sessionEmail = 'sponsor@example.com';
  world.payingRow = { status: 'Active', monthlyAmount: '25.00' };
  const r = await start({ ...kidA, pageNumber: 12 });
  assert.equal(r.status, 409);
  assert.equal(r.data.alreadySponsoring, true);
  assert.match(r.data.error, /already sponsor Naume every month/);
  assert.equal(world.created.length, 0);
});

test('a holder row does not count as paying', async () => {
  reset();
  world.sessionEmail = 'holder@example.com';
  world.payingRow = { status: 'Holder', monthlyAmount: '0' };
  const r = await start({ ...kidA, pageNumber: 12 });
  assert.equal(r.status, 200);
});

// A Stay bought with the shirt that was never tied to the number: a
// paying row with no kid on it, and the number held on a $0 row.
const looseStay = { id: 'stay-1', status: 'Active', monthlyAmount: '25.00', childId: null, childIdLegacy: null, claimedShirtNumber: null, sponsorshipStartDate: '2025-03-03', childRevealedAt: null, createdAt: '2025-03-03T12:00:00.000Z' };
const holds70 = { id: 'hold-70', status: 'Holder', monthlyAmount: '0.00', childId: null, childIdLegacy: 'HSP/BAN-070', claimedShirtNumber: 70, sponsorshipStartDate: '2025-03-20', childRevealedAt: null, createdAt: '2025-03-20T12:00:00.000Z' };

test('the Stay that came with their shirt already pays for this kid: refused from the kid roster page', async () => {
  reset();
  world.sessionEmail = 'stay@example.com';
  world.payingRow = { status: 'Holder', monthlyAmount: '0' };
  world.ownRows = [looseStay, holds70];
  // They hold #70. The request comes from #12, the same kid.
  const r = await start({ ...kidA, pageNumber: 12 });
  assert.equal(r.status, 409);
  assert.equal(r.data.alreadySponsoring, true);
  assert.equal(world.created.length, 0);
  assert.equal(world.ownRowsLooks, 1);
});

test('the same Stay does not block a sponsorship of a different kid', async () => {
  reset();
  world.sessionEmail = 'stay@example.com';
  world.ownRows = [looseStay, holds70];
  const r = await start({ childRecordId: KID_B, childId: 'HSP/BAN-030', childDisplayName: 'Isaiah Okot', pageNumber: 30 });
  assert.equal(r.status, 200);
  assert.equal(r.sent.metadata.child_record_id, KID_B);
});

test('a Stay bought after the number was claimed is a newer shirt, so the kid of the old number can still be sponsored', async () => {
  reset();
  world.sessionEmail = 'stay@example.com';
  world.ownRows = [{ ...looseStay, sponsorshipStartDate: '2025-06-01' }, holds70];
  const r = await start({ ...kidA, pageNumber: 12 });
  assert.equal(r.status, 200);
});

test('a monthly that names the kid only by a later number: refused from the kid roster page', async () => {
  reset();
  world.sessionEmail = 'sponsor@example.com';
  // Bound to #70 by the claim: the number and no kid id.
  world.ownRows = [{ ...holds70, id: 'pays-70', status: 'Active', monthlyAmount: '25.00' }];
  const r = await start({ ...kidA, pageNumber: 12 });
  assert.equal(r.status, 409);
  assert.equal(world.created.length, 0);
  // The same row says nothing about kid B.
  reset();
  world.sessionEmail = 'sponsor@example.com';
  world.ownRows = [{ ...holds70, id: 'pays-70', status: 'Active', monthlyAmount: '25.00' }];
  const other = await start({ childRecordId: KID_B, childId: 'HSP/BAN-030', childDisplayName: 'Isaiah Okot', pageNumber: 30 });
  assert.equal(other.status, 200);
});

test('paid seconds ago (Stripe has it, our records do not yet): refused', async () => {
  reset();
  world.sessionEmail = 'sponsor@example.com';
  world.customers = ['cus_a'];
  world.liveSubs.cus_a = [{ order_type: 'sponsorship', child_record_id: KID_A }];
  const r = await start({ ...kidA, pageNumber: 12 });
  assert.equal(r.status, 409);
  assert.equal(world.created.length, 0);
});

test('a live sponsorship of a different kid does not block this one', async () => {
  reset();
  world.sessionEmail = 'sponsor@example.com';
  world.customers = ['cus_a'];
  world.liveSubs.cus_a = [{ order_type: 'sponsorship', child_record_id: KID_B }];
  const r = await start({ ...kidA, pageNumber: 12 });
  assert.equal(r.status, 200);
});

test('a failed look at our records still checks Stripe, and still lets a real sponsor through', async () => {
  reset();
  world.sessionEmail = 'sponsor@example.com';
  world.recordLookThrows = true;
  world.customers = ['cus_a'];
  world.liveSubs.cus_a = [{ order_type: 'sponsorship', child_record_id: KID_A }];
  assert.equal((await start({ ...kidA, pageNumber: 12 })).status, 409);

  reset();
  world.sessionEmail = 'sponsor@example.com';
  world.recordLookThrows = true;
  assert.equal((await start({ ...kidA, pageNumber: 12 })).status, 200);
});

test('one-tap buyer: checked on their own Stripe customer, not on a typed email', async () => {
  reset();
  world.liveSubs.cus_buyer = [{ order_type: 'sponsorship', child_record_id: KID_A }];
  const blocked = await start({ ...kidA, existingCustomerId: 'cus_buyer', buyerEmail: 'buyer@example.com' });
  assert.equal(blocked.status, 409);
  assert.deepEqual(world.lookedUpEmails, []);

  reset();
  const ok = await start({ ...kidA, existingCustomerId: 'cus_buyer', buyerEmail: 'buyer@example.com' });
  assert.equal(ok.status, 200);
  assert.equal(ok.sent.customer, 'cus_buyer');
});
