/**
 * The campus newsletter went to every donor with no unsubscribe link
 * and never read who had unsubscribed. These drive the real newsletter
 * tool with a stand-in database and mail senders, and the real email
 * wrapper with a stand-in mail transport. Pins: anyone who unsubscribed
 * is left out of every variant; if the unsubscribe list cannot be read,
 * nothing goes out; every newsletter email carries the link in the
 * footer, the plain-text copy and the header.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require('node:module');

process.env.UNSUBSCRIBE_SECRET = process.env.UNSUBSCRIBE_SECRET || 'test-secret-for-unsubscribe-links';

const root = path.join(__dirname, '..');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const schema = require(path.join(root, 'src', 'lib', 'db', 'schema'));

const world = {
  unsubscribed: new Set<string>(),
  unsubscribedThrows: false,
  sponsorSends: [] as string[],
  otherSends: [] as string[],
  rowWrites: [] as Array<Record<string, any>>,
  transport: [] as Array<Record<string, any>>,
};

/** Rows by table, the way the tool asks for them. */
function rowsFor(table: unknown): unknown[] {
  if (table === schema.newsletters)
    return [{ id: 'nl_1', title: 'December', subject: 'December at the campus', bodyHtml: '<p>Hello.</p>', status: 'Draft', teaser: '' }];
  if (table === schema.sponsorships)
    return [
      { id: 's1', sponsorEmail: 'stay@example.com', sponsorName: 'Stay', sponsorCode: 'C1', childId: 'k1', childIdLegacy: null, claimedShirtNumber: 12 },
      { id: 's2', sponsorEmail: 'Gone@Example.com', sponsorName: 'Gone', sponsorCode: 'C2', childId: 'k2', childIdLegacy: null, claimedShirtNumber: 13 },
    ];
  if (table === schema.children)
    return [
      { id: 'k1', firstName: 'Naume', displayName: 'Naume', shirtNumber: 12 },
      { id: 'k2', firstName: 'Aaron', displayName: 'Aaron', shirtNumber: 13 },
    ];
  if (table === schema.donors)
    return [
      { email: 'buyer@example.com', name: 'Buyer', communicationOptIn: false },
      { email: 'Left@Example.com', name: 'Left', communicationOptIn: false },
      { email: 'gone@example.com', name: 'Gone', communicationOptIn: false },
    ];
  if (table === schema.donations) return [{ email: 'buyer@example.com' }, { email: 'left@example.com' }];
  return [];
}
function query() {
  let table: unknown;
  const q: any = {
    from: (t: unknown) => ((table = t), q),
    where: () => q,
    innerJoin: () => q,
    leftJoin: () => q,
    orderBy: () => q,
    limit: () => q,
    then: (ok: (v: unknown[]) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(rowsFor(table)).then(ok, bad),
  };
  return q;
}
const fakeDb = {
  select: () => query(),
  update: () => ({ set: (v: Record<string, any>) => ({ where: async () => void world.rowWrites.push(v) }) }),
};
const ok = async () => ({ success: true, data: { provider: 'test' } });
const toolStubs: Record<string, unknown> = {
  '../../db/client': { db: fakeDb },
  '../../unsubscribes': {
    emailsThatUnsubscribed: async () => {
      if (world.unsubscribedThrows) throw new Error('db down');
      return world.unsubscribed;
    },
  },
  '../../email': {
    sendNewsletterNotificationEmail: async (p: { sponsorEmail: string }) => (world.sponsorSends.push(p.sponsorEmail), ok()),
    sendNewsletterNotificationEmailForNonSponsor: async (p: { recipientEmail: string }) => (world.otherSends.push(p.recipientEmail), ok()),
    sendNewsletterNotificationEmailForLegacyDonor: async (p: { recipientEmail: string }) => (world.otherSends.push(p.recipientEmail), ok()),
  },
  '../../logger': { logger: { info() {}, warn() {}, error() {}, debug() {}, maskEmail: () => '***' } },
};
const emailStubs: Record<string, unknown> = {
  './logger': toolStubs['../../logger'],
  './env': { getEmailConfig: () => ({ enabled: true, fromEmail: 'kevin@beanumber.org', fromName: 'Kevin' }) },
  './gmail': {
    isGmailConfigured: () => true,
    sendEmailViaGmail: async (o: Record<string, any>) => (world.transport.push(o), { success: true, messageId: 'm1' }),
  },
};

function load(rel: string, stubs: Record<string, unknown>) {
  const realLoad = Module._load;
  Module._load = function (this: unknown, request: string, ...rest: unknown[]) {
    if (request in stubs) return stubs[request];
    return realLoad.call(this, request, ...rest);
  };
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(path.join(root, 'src', 'lib', ...rel.split('/')));
  } finally {
    Module._load = realLoad;
  }
}
const tool = load('tools/email/send-campus-newsletter', toolStubs);
const email = load('email', emailStubs);

function reset() {
  world.unsubscribed = new Set(['gone@example.com', 'left@example.com']);
  world.unsubscribedThrows = false;
  world.sponsorSends = [];
  world.otherSends = [];
  world.rowWrites = [];
  world.transport = [];
}

test('anyone who unsubscribed is left out of every newsletter variant', async () => {
  reset();
  const r = await tool.sendCampusNewsletterTool({ newsletterId: '00000000-0000-0000-0000-000000000001' });
  assert.equal(r.success, true, r.error);
  assert.deepEqual(world.sponsorSends, ['stay@example.com']);
  assert.deepEqual(world.otherSends, ['buyer@example.com']);
  assert.equal(r.data.suppressedCount, 1);
});

test('the dry run counts the same people the send reaches', async () => {
  reset();
  const r = await tool.sendCampusNewsletterTool({ newsletterId: '00000000-0000-0000-0000-000000000001', dryRun: true });
  assert.equal(r.data.recipientCount, 1);
  assert.equal(r.data.nonSponsorRecipientCount, 1);
  assert.deepEqual([...world.sponsorSends, ...world.otherSends], []);
});

test('if the unsubscribe list cannot be read, nobody gets the newsletter', async () => {
  reset();
  world.unsubscribedThrows = true;
  const r = await tool.sendCampusNewsletterTool({ newsletterId: '00000000-0000-0000-0000-000000000001' });
  assert.equal(r.success, false);
  assert.deepEqual([...world.sponsorSends, ...world.otherSends], []);
  assert.equal(world.rowWrites.at(-1)?.status, 'Failed');
});

test('a newsletter email carries the unsubscribe link three ways', async () => {
  reset();
  const r = await email.sendNewsletterNotificationEmailForNonSponsor({
    recipientEmail: 'Buyer@Example.com',
    recipientName: 'Buyer',
    subject: 'December at the campus',
    teaser: 'Hello.',
  });
  assert.equal(r.success, true);
  const m = world.transport[0];
  assert.deepEqual(m.to, ['Buyer@Example.com']);
  assert.match(m.html, /<a href="https:\/\/www\.beanumber\.org\/api\/unsubscribe\?email=buyer%40example\.com&amp;token=[^"]+"[^>]*>Unsubscribe<\/a>/);
  assert.match(m.text, /\n\nUnsubscribe: https:\/\/www\.beanumber\.org\/api\/unsubscribe\?email=buyer%40example\.com&token=\S+$/);
  assert.match(m.headers['List-Unsubscribe'], /^<https:\/\/www\.beanumber\.org\/api\/unsubscribe\?[^>]+>$/);
  assert.equal(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
});
