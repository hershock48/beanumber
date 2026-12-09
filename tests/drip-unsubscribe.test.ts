import assert from 'node:assert/strict';
import {
  UNSUBSCRIBE_SLOT,
  afterSend,
  splitUnsubscribed,
  unsubscribeHeaders,
  withUnsubscribeLink,
} from '../src/lib/drip-unsubscribe';
import { fallbackKidPath, signedKidPageUrl, verifyRecoveryToken } from '../src/lib/recovery-tokens';
import {
  browserStartedCheckout,
  freshSponsorPayer,
  newCheckoutBrowserKey,
  paidAt,
} from '../src/lib/sponsor-checkout-guard';

const url = 'https://www.beanumber.org/api/unsubscribe?email=a%40b.co&token=abc-_';

// The footer slot becomes the recipient's own link, with the & escaped.
const footer = `<body><p>Hi</p><p>beanumber.org${UNSUBSCRIBE_SLOT}</p></body>`;
const sent = withUnsubscribeLink(footer, url);
assert.ok(!sent.includes(UNSUBSCRIBE_SLOT));
assert.match(sent, /<a href="https:\/\/www\.beanumber\.org\/api\/unsubscribe\?email=a%40b\.co&amp;token=abc-_"[^>]*>Unsubscribe<\/a>/);
// An email written without the slot still goes out with a link.
assert.match(withUnsubscribeLink('<body><p>Hi</p></body>', url), />Unsubscribe<\/a><\/p><\/body>$/);
assert.match(withUnsubscribeLink('<p>Hi</p>', url), />Unsubscribe<\/a><\/p>$/);

// The headers mail apps read for their own Unsubscribe button.
const h = unsubscribeHeaders(url);
assert.equal(h['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
// The web address alone: a mailto: beside it would record nothing.
assert.equal(h['List-Unsubscribe'], `<${url}>`);

// A sent email moves the person on. A failed one keeps them on the same
// email, tried again tomorrow.
assert.deepEqual(afterSend(true, 0, 5, 3), { stage: 1, nextInDays: 3 });
assert.deepEqual(afterSend(true, 1, 5, undefined), { stage: 2, nextInDays: 7 });
assert.deepEqual(afterSend(true, 4, 5, 3), { stage: 5, nextInDays: null });
assert.deepEqual(afterSend(false, 0, 5, 3), { stage: 0, nextInDays: 1 });
assert.deepEqual(afterSend(false, 4, 5, 3), { stage: 4, nextInDays: 1 });

// Unsubscribed people leave the run, whatever the case of their email.
const due = [{ email: 'Stay@Example.com' }, { email: ' Gone@Example.com ' }, { email: 'also@example.com' }];
const split = splitUnsubscribed(due, new Set(['gone@example.com']));
assert.deepEqual(split.send.map(d => d.email), ['Stay@Example.com', 'also@example.com']);
assert.deepEqual(split.skip.map(d => d.email), [' Gone@Example.com ']);
assert.equal(splitUnsubscribed(due, new Set()).skip.length, 0);

// ── The welcome email's link signs the sponsor in ──────────────────
process.env.CRON_SECRET = process.env.CRON_SECRET || 'test-secret-for-recovery-tokens';
const link = signedKidPageUrl('https://www.beanumber.org/', 'BAN-TEST-1', 12);
assert.ok(link);
const token = decodeURIComponent(new URL(link as string).searchParams.get('t') as string);
assert.equal(new URL(link as string).pathname, '/api/sponsor/recover/callback');
assert.deepEqual(verifyRecoveryToken(token), { sponsorCode: 'BAN-TEST-1', shirtNumber: 12 });
// Good for three days, and the number rides beside it so a link opened
// later still lands on the kid's page instead of an error.
const life = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString()).e - Math.floor(Date.now() / 1000);
assert.ok(life > 3 * 86400 - 60 && life <= 3 * 86400);
assert.equal(new URL(link as string).searchParams.get('n'), '12');
assert.equal(fallbackKidPath('12'), '/children/12');
for (const bad of [null, '', '0', '012', '-3', '12a', '//evil.example', '1234567']) assert.equal(fallbackKidPath(bad), null);
// No code or no number: no signed link, and the caller uses the plain page.
assert.equal(signedKidPageUrl('https://www.beanumber.org', '', 12), null);
assert.equal(signedKidPageUrl('https://www.beanumber.org', 'BAN-TEST-1', null), null);
assert.equal(signedKidPageUrl('https://www.beanumber.org', 'BAN-TEST-1', 0), null);

// ── Who may be signed in on the way back from Stripe ───────────────
const now = new Date('2026-12-09T15:00:00Z');
const nowSec = Math.floor(now.getTime() / 1000);
const paid = {
  mode: 'subscription',
  status: 'complete',
  payment_status: 'paid',
  created: nowSec - 120,
  metadata: { order_type: 'sponsorship', child_display_name: 'Naume' },
  customer_details: { email: ' New.Person@Example.com ' },
};
assert.equal(freshSponsorPayer(paid, now), 'new.person@example.com');
// Not paid, not finished, not a sponsorship, or not a subscription: nobody.
assert.equal(freshSponsorPayer({ ...paid, payment_status: 'unpaid' }, now), null);
assert.equal(freshSponsorPayer({ ...paid, status: 'open' }, now), null);
assert.equal(freshSponsorPayer({ ...paid, mode: 'payment' }, now), null);
assert.equal(freshSponsorPayer({ ...paid, metadata: { order_type: 'shirt' } }, now), null);
// An old link does not sign anyone in: half an hour, then it is only a thank-you page.
assert.equal(freshSponsorPayer({ ...paid, created: nowSec - 31 * 60 }, now), null);
assert.equal(freshSponsorPayer({ ...paid, created: nowSec + 600 }, now), null);
assert.equal(freshSponsorPayer({ ...paid, created: null }, now), null);
// No usable email: nobody.
assert.equal(freshSponsorPayer({ ...paid, customer_details: { email: 'not-an-email' } }, now), null);
assert.equal(freshSponsorPayer({ ...paid, customer_details: null }, now), null);
assert.equal(freshSponsorPayer(null, now), null);

// "Did we know this email before?" is asked of rows older than the
// payment itself, read off the subscription Stripe made.
assert.deepEqual(paidAt({ subscription: { id: 'sub_1', created: nowSec - 5 } }), {
  at: new Date((nowSec - 5) * 1000),
  subscriptionId: 'sub_1',
});
assert.equal(paidAt({ subscription: 'sub_1' }), null);
assert.equal(paidAt({ subscription: null }), null);
assert.equal(paidAt({ subscription: { id: 'sub_1', created: 0 } }), null);
assert.equal(paidAt({ subscription: { id: 'cus_1', created: nowSec } }), null);
assert.equal(paidAt(null), null);

// The checkout is tied to the browser that started it.
const browserKey = newCheckoutBrowserKey();
assert.equal(browserKey.hash.length, 64);
assert.notEqual(newCheckoutBrowserKey().key, browserKey.key);
assert.equal(browserStartedCheckout(browserKey.key, { browser_key_hash: browserKey.hash }), true);
assert.equal(browserStartedCheckout('some-other-key', { browser_key_hash: browserKey.hash }), false);
assert.equal(browserStartedCheckout('', { browser_key_hash: browserKey.hash }), false);
assert.equal(browserStartedCheckout(browserKey.key, {}), false);
assert.equal(browserStartedCheckout(browserKey.key, null), false);
// The hash itself is not the key.
assert.equal(browserStartedCheckout(browserKey.hash, { browser_key_hash: browserKey.hash }), false);

console.log('drip-unsubscribe: ok');
