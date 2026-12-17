import test from 'node:test';
import assert from 'node:assert/strict';
import { fromHeader } from '../src/lib/from-header';

test('the inbox shows the sender name, not just the address', () => {
  assert.equal(fromHeader('kevin@beanumber.org', 'Kevin at Be A Number'), '"Kevin at Be A Number" <kevin@beanumber.org>');
  assert.equal(fromHeader('kevin@beanumber.org', 'Be A Number, International'), '"Be A Number, International" <kevin@beanumber.org>');
});

test('no name leaves the bare address', () => {
  for (const n of ['', '  ', null, undefined]) assert.equal(fromHeader('kevin@beanumber.org', n), 'kevin@beanumber.org');
});

test('a name cannot break the header', () => {
  assert.equal(fromHeader('a@b.org', 'Jo "J" \r\nBcc: x@y.com'), '"Jo \\"J\\"  Bcc: x@y.com" <a@b.org>');
  assert.equal(fromHeader('a@b.org', 'José'), '=?UTF-8?B?Sm9zw6k=?= <a@b.org>');
});
