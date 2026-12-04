import test from 'node:test';
import assert from 'node:assert/strict';
import { greetingName } from '../src/lib/greeting-name';

test('greetingName keeps real first names', () => {
  assert.equal(greetingName('Brenda Mack'), 'Brenda');
  assert.equal(greetingName('DeAnn Smith'), 'DeAnn');
  assert.equal(greetingName('CAROLE CASCARELLI'), 'Carole');
  assert.equal(greetingName('mariah keefe'), 'Mariah');
});

test('greetingName drops placeholders and junk', () => {
  for (const n of ['Anonymous', 'anonymous', 'ANONYMOUS DONOR', 'Guest', 'Customer', 'N/A', 'test', 'Mr. Smith', 'joe@example.com', '9282572170', '', null, undefined]) {
    assert.equal(greetingName(n), '', String(n));
  }
});

test('greetingName keeps initials in capitals', () => {
  assert.equal(greetingName('L.H. Cressia'), 'L.H.');
  assert.equal(greetingName('l.h.'), 'L.H.');
});
