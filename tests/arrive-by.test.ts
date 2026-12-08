import assert from 'node:assert/strict';
import { CHRISTMAS_CUTOFF, CHRISTMAS_OVER, arriveBy } from '../src/lib/arrive-by';

// Before the cut-off: the order-by date, and it says whose estimate it is.
const early = arriveBy(new Date('2026-12-08T15:00:00Z'));
assert.equal(early?.inTime, true);
assert.match(early?.line ?? '', /Wednesday, December 9/);
assert.match(early?.line ?? '', /estimate/);
// December 9, 2026 is a Wednesday, and 23:00 UTC is 6 pm Eastern.
assert.equal(new Date('2026-12-09T12:00:00Z').getUTCDay(), 3);
assert.equal(CHRISTMAS_CUTOFF.toISOString(), '2026-12-09T23:00:00.000Z');

// One minute before and at the cut-off.
assert.equal(arriveBy(new Date(CHRISTMAS_CUTOFF.getTime() - 60_000))?.inTime, true);
const late = arriveBy(CHRISTMAS_CUTOFF);
assert.equal(late?.inTime, false);
assert.match(late?.line ?? '', /after Christmas/);
// Never promises a date once the cut-off has passed.
assert.doesNotMatch(late?.line ?? '', /December 9/);

// The gift card link shows only once a gift can no longer arrive in time.
assert.equal(early?.cardLink, undefined);
assert.match(late?.cardLink ?? '', /Print a card/);
assert.doesNotMatch(late?.cardLink ?? '', /—/);

// Christmas Day still says it; the day after, nothing.
assert.equal(arriveBy(new Date('2026-12-25T20:00:00Z'))?.inTime, false);
assert.equal(arriveBy(CHRISTMAS_OVER), null);
assert.equal(arriveBy(new Date('2027-03-01T00:00:00Z')), null);

// No em dashes in buyer copy.
for (const d of ['2026-12-08T15:00:00Z', '2026-12-12T15:00:00Z']) {
  assert.doesNotMatch(arriveBy(new Date(d))?.line ?? '', /—/);
}

console.log('arrive-by: ok');
