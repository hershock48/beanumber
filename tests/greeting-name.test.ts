import test from 'node:test';
import assert from 'node:assert/strict';
import { greetingName, resolveBuyerName } from '../src/lib/greeting-name';
import { shirtConfirmationEmail } from '../src/lib/shirt-confirmation-email';
import { shippedEmail } from '../src/lib/printful/shipped-email';
import { packingSlipMessage } from '../src/lib/printful/orders-copy';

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

// Kevin's own order, 2026-12-17: the cart's optional name box and the
// cardholder name were blank, his full name was on the shipping form,
// and both order emails said Anonymous.
test('the buyer name falls back to the shipping form before Anonymous', () => {
  assert.equal(resolveBuyerName({ typed: '', cardholder: null, shipping: 'Kevin Hershock' }), 'Kevin Hershock');
  assert.equal(resolveBuyerName({ typed: 'Kev', cardholder: 'Kevin Hershock', shipping: 'Pat' }), 'Kev');
  assert.equal(resolveBuyerName({ typed: ' ', cardholder: ' Kevin Hershock ', shipping: 'Pat' }), 'Kevin Hershock');
  assert.equal(resolveBuyerName({}), 'Anonymous');
});

test('the donate page saying "Anonymous" never beats the name typed at Stripe', () => {
  assert.equal(resolveBuyerName({ typed: 'Anonymous', cardholder: 'LaTacha Banks' }), 'LaTacha Banks');
});

test('a gift shipped to someone else is not credited to them', () => {
  assert.equal(resolveBuyerName({ shipping: 'Pat Recipient', shipsToSomeoneElse: true }), 'Anonymous');
  assert.equal(resolveBuyerName({ cardholder: 'Kevin Hershock', shipping: 'Pat Recipient', shipsToSomeoneElse: true }), 'Kevin Hershock');
});

test('no email greets anyone as Anonymous', () => {
  const order = { email: 'x@example.com', shirtName: 'Hoodie', shirtColor: 'Sand', shirtSize: '2XL', amount: 50, printful: true, piece: 'hoodie' };
  for (const name of ['Anonymous', '']) {
    const confirmation = shirtConfirmationEmail({ ...order, name }, 'https://www.beanumber.org').html;
    const shipped = shippedEmail({ name, productId: 'hoodie' }).html;
    for (const html of [confirmation, shipped]) {
      assert.match(html, /Hey there,/);
      assert.doesNotMatch(html, /anonymous/i);
    }
  }
  assert.match(shirtConfirmationEmail({ ...order, name: 'Kevin Hershock' }, 'https://www.beanumber.org').html, /Hey Kevin,/);
});

test('a gift note with no buyer name goes unsigned', () => {
  const slip = packingSlipMessage('hoodie', { giftNote: 'Merry Christmas', giftFrom: 'Anonymous' });
  assert.match(slip, /^Merry Christmas\n/);
  assert.doesNotMatch(slip, /From /);
  assert.match(packingSlipMessage('hoodie', { giftNote: 'Merry Christmas', giftFrom: 'Kevin Hershock' }), /From Kevin/);
});
