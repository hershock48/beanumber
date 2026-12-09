/**
 * Monthly renewals were never written down: Stripe sends the
 * subscription on an invoice at parent.subscription_details, and the
 * webhook read invoice.subscription, which newer versions leave out.
 * These pin both shapes, and drive the real renewal tool with a
 * renewal in today's shape.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require('node:module');
import {
  invoicePaymentIntentId,
  invoiceSubscriptionId,
  renewalInputFromInvoice,
  subscriptionPeriodEnd,
} from '../src/lib/stripe-invoice';

/** A paid renewal the way our webhook endpoint receives it today. */
const renewalNow = () => ({
  id: 'in_1UkWEwJ6itOAgg6vTEST',
  object: 'invoice',
  billing_reason: 'subscription_cycle',
  customer: 'cus_TEST1',
  customer_email: 'Sponsor@Example.com',
  customer_name: 'Pat Sponsor',
  amount_paid: 2500,
  currency: 'usd',
  created: 1796770060,
  parent: {
    type: 'subscription_details',
    quote_details: null,
    subscription_details: { metadata: {}, subscription: 'sub_1TESTNEW' },
  },
  lines: {
    data: [
      {
        id: 'il_1',
        parent: {
          type: 'subscription_item_details',
          subscription_item_details: { subscription: 'sub_1TESTNEW', subscription_item: 'si_1' },
        },
      },
    ],
  },
});

test('the subscription is found in the new place, the old place, and on the lines', () => {
  assert.equal(invoiceSubscriptionId(renewalNow()), 'sub_1TESTNEW');
  assert.equal(invoiceSubscriptionId({ subscription: 'sub_OLD' }), 'sub_OLD');
  assert.equal(invoiceSubscriptionId({ subscription: { id: 'sub_OLDOBJ' } }), 'sub_OLDOBJ');
  assert.equal(
    invoiceSubscriptionId({ parent: { subscription_details: { subscription: { id: 'sub_EXPANDED' } } } }),
    'sub_EXPANDED'
  );
  const onlyLines = renewalNow() as Record<string, any>;
  delete onlyLines.parent;
  assert.equal(invoiceSubscriptionId(onlyLines), 'sub_1TESTNEW');
  // An invoice with no subscription (a one-off) has none, and nothing
  // that is not a subscription id is taken for one.
  assert.equal(invoiceSubscriptionId({ parent: { type: 'quote_details', subscription_details: null } }), '');
  assert.equal(invoiceSubscriptionId({ subscription: 'cus_NOTASUB' }), '');
  assert.equal(invoiceSubscriptionId(null), '');
});

test('the payment intent comes from either shape, and is left out when Stripe sends none', () => {
  assert.equal(invoicePaymentIntentId({ payment_intent: 'pi_OLD' }), 'pi_OLD');
  assert.equal(invoicePaymentIntentId({ payment_intent: { id: 'pi_OLDOBJ' } }), 'pi_OLDOBJ');
  assert.equal(
    invoicePaymentIntentId({ payments: { data: [{ payment: { type: 'payment_intent', payment_intent: 'pi_NEW' } }] } }),
    'pi_NEW'
  );
  assert.equal(invoicePaymentIntentId(renewalNow()), undefined);
});

test('the period end is read off the item first, then the old top-level field', () => {
  assert.equal(subscriptionPeriodEnd({ items: { data: [{ current_period_end: 1798000000 }] } })?.getTime(), 1798000000000);
  assert.equal(subscriptionPeriodEnd({ current_period_end: 1797000000 })?.getTime(), 1797000000000);
  assert.equal(subscriptionPeriodEnd({ items: { data: [{}] } }), null);
});

// ── The renewal tool, fed what the webhook now hands it ────────────

const world = {
  recorded: [] as Array<Record<string, any>>,
  emails: [] as string[],
};
const stubs: Record<string, unknown> = {
  '../../email': {
    sendRecurringDonationThankYouEmail: async (to: string) => {
      world.emails.push(to);
      return { success: true, data: { provider: 'test' } };
    },
  },
  '../../db/mutations': {
    recordDonation: async (d: Record<string, any>) => {
      world.recorded.push(d);
      return { id: 'don_1', ...d };
    },
    upsertDonorByEmail: async () => ({ id: 'donor_1' }),
  },
  '../../db/queries': {
    getDonorByStripeCustomerId: async () => ({ id: 'donor_1' }),
    getSponsorshipByStripeSubscriptionId: async (id: string) =>
      id === 'sub_1TESTNEW' ? { childDisplayName: 'Naume Akello', childId: 'child_1' } : null,
    getChildByRecordId: async () => null,
  },
  '../../logger': {
    logger: { info() {}, warn() {}, error() {}, debug() {}, maskEmail: () => '***' },
  },
};
const realLoad = Module._load;
Module._load = function (this: unknown, request: string, ...rest: unknown[]) {
  if (request in stubs) return stubs[request];
  return realLoad.call(this, request, ...rest);
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const tool = require(path.join(__dirname, '..', 'src', 'lib', 'tools', 'donation', 'process-recurring-payment'));
Module._load = realLoad;

/** Exactly what the webhook hands the tool. */
const webhookInput = renewalInputFromInvoice;

test("a renewal in today's shape is written down, tagged to the kid, with no email", async () => {
  world.recorded = [];
  world.emails = [];
  const r = await tool.processRecurringPaymentTool(webhookInput(renewalNow()));
  assert.equal(r.success, true, r.error);
  assert.equal(world.recorded.length, 1);
  const d = world.recorded[0];
  assert.equal(d.donationAmount, 25);
  assert.equal(d.recurringDonation, true);
  assert.equal(d.donationSource, 'Sponsorship');
  assert.deepEqual(d.designatedToChildIds, ['child_1']);
  assert.match(d.donationNote, /^Sponsorship renewal for Naume Akello \(sub_1TESTNEW, invoice in_1UkWEwJ6itOAgg6vTEST\)$/);
  // No payment intent in the payload: the invoice id keeps a retry from
  // writing the same renewal twice.
  assert.equal(d.stripePaymentIntentId, 'in_1UkWEwJ6itOAgg6vTEST');
  // The monthly email stays off until Kevin turns it on.
  assert.equal(tool.RENEWAL_EMAIL_ON, false);
  assert.deepEqual(world.emails, []);
});

test('the first invoice of a new sponsorship is left to the checkout, as before', async () => {
  world.recorded = [];
  const first = { ...renewalNow(), billing_reason: 'subscription_create' };
  const r = await tool.processRecurringPaymentTool(webhookInput(first));
  assert.equal(r.success, true);
  assert.equal(r.data.skipped, true);
  assert.deepEqual(world.recorded, []);
});
