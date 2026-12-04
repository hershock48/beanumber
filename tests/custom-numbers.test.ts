import assert from 'node:assert/strict';
import {
  CUSTOM_NUMBERS_ON,
  CUSTOM_NUMBER_PREMIUM,
  canPickNumber,
  customNumberFromNotes,
  customNumberMessage,
  customNumberNotesLine,
  formatShirtNumber,
  judgeCustomNumber,
  parseWantedNumber,
} from '../src/lib/custom-numbers';
import { giftNoteFromNotes, giftNoteNotesLine, notesSayMonthly } from '../src/lib/printful/orders-copy';

const EM_DASH = /—|&mdash;/;

// Off until Kevin sets the price.
assert.equal(CUSTOM_NUMBERS_ON, false);
assert.ok(CUSTOM_NUMBER_PREMIUM > 0);
assert.equal(canPickNumber({ fulfillment: 'printful', continueMonthly: true }), CUSTOM_NUMBERS_ON);
// Never without the $25 a month, never on an in-house tee.
assert.equal(canPickNumber({ fulfillment: 'printful', continueMonthly: false }), false);
assert.equal(canPickNumber({ fulfillment: 'inhouse', continueMonthly: true }), false);

assert.equal(formatShirtNumber(7), '#0007');
assert.equal(formatShirtNumber(318), '#0318');
assert.equal(formatShirtNumber(12345), '#12345');

assert.equal(parseWantedNumber('318'), 318);
assert.equal(parseWantedNumber(' #0318 '), 318);
assert.equal(parseWantedNumber(318), 318);
assert.equal(parseWantedNumber('0'), null);
assert.equal(parseWantedNumber('-4'), null);
assert.equal(parseWantedNumber('3.5'), null);
assert.equal(parseWantedNumber('318a'), null);
assert.equal(parseWantedNumber('123456'), null);
assert.equal(parseWantedNumber(''), null);
assert.equal(parseWantedNumber(null), null);

// Only the Active batch, only free numbers.
const taken = new Set([301, 302, 340]);
assert.equal(judgeCustomNumber(318, 301, 450, taken), 'ok');
assert.equal(judgeCustomNumber(340, 301, 450, taken), 'taken');
assert.equal(judgeCustomNumber(23, 301, 450, taken), 'outside');
assert.equal(judgeCustomNumber(451, 301, 450, taken), 'outside');
assert.equal(judgeCustomNumber(450, 301, 450, taken), 'ok');

for (const verdict of ['ok', 'taken', 'outside'] as const) {
  const m = customNumberMessage(318, verdict, 301, 450);
  assert.doesNotMatch(m, EM_DASH);
  assert.ok(m.length < 140);
}
assert.match(customNumberMessage(23, 'outside', 301, 450), /301 to 450/);
// Never says whose shirt or which kid.
assert.doesNotMatch(customNumberMessage(340, 'taken', 301, 450), /@|name/i);

// The notes line, next to the monthly marker and the gift note.
assert.equal(customNumberNotesLine(null), '');
assert.equal(customNumberNotesLine(0), '');
const notes = `Printful dropship +monthly${customNumberNotesLine(318)}${giftNoteNotesLine('Merry Christmas!')}`;
assert.equal(customNumberFromNotes(notes), 318);
assert.equal(giftNoteFromNotes(notes), 'Merry Christmas!');
assert.equal(notesSayMonthly(notes), true);
assert.equal(customNumberFromNotes('Printful dropship'), null);
assert.equal(customNumberFromNotes(null), null);
// A gift note that looks like the line is still only a gift note.
assert.equal(customNumberFromNotes(`Printful dropship${giftNoteNotesLine('Custom number: 7')}`), null);

console.log('custom-numbers: ok');
