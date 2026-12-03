import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mintSponsorSessionValue,
  verifySponsorSessionValue,
} from '../src/lib/sponsor-session';
import { makeClaimConfirmToken, makeRecoveryToken } from '../src/lib/recovery-tokens';

process.env.CRON_SECRET = process.env.CRON_SECRET || 'test-cron-secret-0123456789';

const NOW = new Date('2026-12-03T12:00:00Z');

function b64(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

test('mint then verify returns the session, email lowercased', () => {
  const { value, expires } = mintSponsorSessionValue(' Ronna@Example.com ', 'BAN-2026-001', {
    now: NOW,
  });
  assert.match(value, /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  const s = verifySponsorSessionValue(value, { now: NOW });
  assert.ok(s);
  assert.equal(s.email, 'ronna@example.com');
  assert.equal(s.sponsorCode, 'BAN-2026-001');
  assert.equal(s.expires.getTime(), expires.getTime());
  // 365 days by default.
  assert.equal(expires.getTime() - NOW.getTime(), 365 * 24 * 60 * 60 * 1000);
});

test('old unsigned JSON cookie is refused', () => {
  const legacy = JSON.stringify({
    email: 'ronna@example.com',
    sponsorCode: 'BAN-2026-001',
    expires: '2027-12-01T00:00:00.000Z',
  });
  assert.equal(verifySponsorSessionValue(legacy, { now: NOW }), null);
  assert.equal(verifySponsorSessionValue(encodeURIComponent(legacy), { now: NOW }), null);
});

test('swapping the email in the payload breaks the signature', () => {
  const { value } = mintSponsorSessionValue('attacker@example.com', '', { now: NOW });
  const [v, , sig] = value.split('.');
  const forged = `${v}.${b64({ m: 'ronna@example.com', c: '', x: 1_900_000_000 })}.${sig}`;
  assert.equal(verifySponsorSessionValue(forged, { now: NOW }), null);
});

test('a flipped signature byte, a missing part, or a wrong version is refused', () => {
  const { value } = mintSponsorSessionValue('ronna@example.com', 'BAN-2026-001', { now: NOW });
  const [v, payload, sig] = value.split('.');
  const flipped = sig.slice(0, -1) + (sig.endsWith('A') ? 'B' : 'A');
  assert.equal(verifySponsorSessionValue(`${v}.${payload}.${flipped}`, { now: NOW }), null);
  assert.equal(verifySponsorSessionValue(`${v}.${payload}`, { now: NOW }), null);
  assert.equal(verifySponsorSessionValue(`v2.${payload}.${sig}`, { now: NOW }), null);
  assert.equal(verifySponsorSessionValue(`${v}.${payload}.`, { now: NOW }), null);
  assert.equal(verifySponsorSessionValue('', { now: NOW }), null);
  assert.equal(verifySponsorSessionValue(undefined, { now: NOW }), null);
});

test('a session signed with another secret is refused', () => {
  const { value } = mintSponsorSessionValue('ronna@example.com', 'BAN-2026-001', { now: NOW });
  const saved = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'a-different-secret';
  try {
    assert.equal(verifySponsorSessionValue(value, { now: NOW }), null);
  } finally {
    process.env.CRON_SECRET = saved;
  }
});

test('expired session is refused; one second before expiry still passes', () => {
  const { value, expires } = mintSponsorSessionValue('ronna@example.com', 'BAN-2026-001', {
    now: NOW,
    maxAgeSeconds: 60,
  });
  assert.ok(verifySponsorSessionValue(value, { now: new Date(expires.getTime() - 1000) }));
  assert.equal(verifySponsorSessionValue(value, { now: expires }), null);
  assert.equal(
    verifySponsorSessionValue(value, { now: new Date(expires.getTime() + 86_400_000) }),
    null
  );
});

test('magic-link and claim-confirm tokens never pass as a session', () => {
  // Same secret, different purpose label in the HMAC input.
  const recovery = makeRecoveryToken('BAN-2026-001', 231);
  const claim = makeClaimConfirmToken('ronna@example.com', 231);
  assert.equal(verifySponsorSessionValue(`v1.${recovery}`), null);
  assert.equal(verifySponsorSessionValue(`v1.${claim}`), null);
});

test('mint refuses an empty email', () => {
  assert.throws(() => mintSponsorSessionValue('  ', 'BAN-2026-001'));
});
