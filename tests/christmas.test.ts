import assert from 'node:assert/strict';
import { CHRISTMAS, christmasCancelPath, christmasIsOpen, isAllowedChristmasAmount } from '../src/lib/christmas';

// Backing out of the payment page returns a giver to the page they gave from.
assert.equal(christmasCancelPath(), '/christmas');
assert.equal(christmasCancelPath(14), '/children/14');

// Open through the last minute of December 31 in Michigan, closed after.
assert.equal(christmasIsOpen(new Date('2026-12-17T15:00:00Z')), true);
assert.equal(christmasIsOpen(new Date('2027-01-01T04:59:00Z')), true);
assert.equal(christmasIsOpen(new Date('2027-01-01T05:00:00Z')), false);

// The buttons and the "different amount" box, and nothing outside them.
for (const amount of CHRISTMAS.amounts) assert.equal(isAllowedChristmasAmount(amount), true);
assert.equal(isAllowedChristmasAmount(CHRISTMAS.customMin), true);
assert.equal(isAllowedChristmasAmount(CHRISTMAS.customMin - 1), false);
assert.equal(isAllowedChristmasAmount(CHRISTMAS.customMax + 1), false);
assert.equal(isAllowedChristmasAmount(30.5), false);

console.log('christmas: ok');
