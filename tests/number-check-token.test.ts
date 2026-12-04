import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeClaimConfirmToken,
  makeNumberCheckToken,
  makeRecoveryToken,
  verifyClaimConfirmToken,
  verifyNumberCheckToken,
  verifyRecoveryToken,
} from '../src/lib/recovery-tokens';

function withSecret(fn: () => void) {
  const old = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'test-only-cron-secret';
  try {
    fn();
  } finally {
    if (old === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = old;
  }
}

test('number-check token round-trips the lowercased email', () => {
  withSecret(() => {
    const t = makeNumberCheckToken('  Holder@Example.com ');
    assert.deepEqual(verifyNumberCheckToken(t), { email: 'holder@example.com' });
  });
});

test('number-check token never signs anyone in', () => {
  // The link rides an email that gets forwarded. It must not work as a
  // sign-in link or as a claim confirmation.
  withSecret(() => {
    const t = makeNumberCheckToken('holder@example.com');
    assert.equal(verifyRecoveryToken(t), null);
    assert.equal(verifyClaimConfirmToken(t), null);
  });
});

test('sign-in and claim tokens are not number-check tokens', () => {
  withSecret(() => {
    assert.equal(verifyNumberCheckToken(makeRecoveryToken('BAN-2026-001', 34)), null);
    assert.equal(verifyNumberCheckToken(makeClaimConfirmToken('a@b.co', 34)), null);
  });
});

test('expired or tampered number-check tokens fail', () => {
  withSecret(() => {
    assert.equal(verifyNumberCheckToken(makeNumberCheckToken('a@b.co', -1)), null);
    const t = makeNumberCheckToken('a@b.co');
    const [p, s] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ k: 'numcheck', m: 'x@y.co', e: 9e9 })).toString('base64url');
    assert.equal(verifyNumberCheckToken(`${forged}.${s}`), null);
    assert.equal(verifyNumberCheckToken(`${p}.${s}x`), null);
    assert.equal(verifyNumberCheckToken(null), null);
  });
});

test('claim token carries a signed switch-from number', () => {
  withSecret(() => {
    const plain = makeClaimConfirmToken('A@x.com', 88);
    assert.deepEqual(verifyClaimConfirmToken(plain), { email: 'a@x.com', shirtNumber: 88 });
    const sw = makeClaimConfirmToken('a@x.com', 88, undefined, 55);
    assert.deepEqual(verifyClaimConfirmToken(sw), { email: 'a@x.com', shirtNumber: 88, switchFrom: 55 });
    // Editing the switch number breaks the signature.
    const [p, s] = sw.split('.');
    const edited = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), s: 7 })
    ).toString('base64url');
    assert.equal(verifyClaimConfirmToken(`${edited}.${s}`), null);
    // Switching to the same number is ignored.
    const same = makeClaimConfirmToken('a@x.com', 88, undefined, 88);
    assert.deepEqual(verifyClaimConfirmToken(same), { email: 'a@x.com', shirtNumber: 88 });
  });
});
