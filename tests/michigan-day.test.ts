/**
 * Gifts and receipts are dated by the Michigan day. The server's clock is
 * on London time, so an evening gift used to be dated the next day, and a
 * gift on the evening of December 31 landed in the next tax year.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { todayInMichigan } from '../src/lib/admin/format-day';

test('8:30 PM in Michigan on December 31 is still December 31', () => {
  assert.equal(todayInMichigan(new Date('2027-01-01T01:30:00Z')), '2026-12-31');
});

test('one minute before midnight in Michigan, winter and summer', () => {
  assert.equal(todayInMichigan(new Date('2027-01-01T04:59:00Z')), '2026-12-31');
  assert.equal(todayInMichigan(new Date('2027-01-01T05:00:00Z')), '2027-01-01');
  assert.equal(todayInMichigan(new Date('2026-07-01T03:59:00Z')), '2026-06-30');
  assert.equal(todayInMichigan(new Date('2026-07-01T04:00:00Z')), '2026-07-01');
});

test('a morning gift keeps its own day', () => {
  assert.equal(todayInMichigan(new Date('2026-12-26T15:00:00Z')), '2026-12-26');
});

test('nothing that records a gift stamps it with the London day', () => {
  const root = path.join(__dirname, '..');
  const webhook = fs.readFileSync(path.join(root, 'src/app/api/webhooks/stripe/route.ts'), 'utf8');
  assert.equal(/const donationDate = new Date\(\)\.toISOString\(\)/.test(webhook), false);
  // The day comes from the time the card was charged, so a resend of the
  // same event after midnight keeps the first day.
  assert.equal(/const donationDate = todayInMichigan\(paidAt\)/.test(webhook), true);
  assert.equal(webhook.includes('handleCheckoutSessionCompleted(session, new Date(event.created * 1000))'), true);
  // A sponsorship start date stays on the UTC day, the same day every
  // claim writer stamps, so the Stay rule compares like with like.
  assert.equal(/sponsorshipStartDate: (today|donationDate),/.test(webhook), false);
  assert.equal((webhook.match(/sponsorshipStartDate: utcDay\(\),/g) || []).length, 3);
  // Receipt dates printed from "now" all name a time zone.
  const bare = webhook.match(/new Date\(\)\.toLocaleDateString\('en-US', \{[^}]*\}\)/g) || [];
  for (const call of bare) assert.equal(call.includes('timeZone'), true, call);
  const renewals = fs.readFileSync(path.join(root, 'src/lib/tools/donation/process-recurring-payment.ts'), 'utf8');
  assert.equal(renewals.includes('paymentDate.slice(0, 10)'), false);
  const writes = fs.readFileSync(path.join(root, 'src/lib/db/mutations.ts'), 'utf8');
  assert.equal(/input\.donationDate \?\? new Date\(\)/.test(writes), false);
});
