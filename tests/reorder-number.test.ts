import assert from 'node:assert/strict';
import { canReorderNumber, reorderNumber } from '../src/lib/reorder-number';
import { SESSION_ITEM_INDEX, isSessionRetryConflict, isUniqueViolation } from '../src/lib/fulfillment-conflict';

// The number a reorder prints is the number the sponsor holds.
// A holder of #230 is tied to a kid whose own number is in the first run.
assert.deepEqual(reorderNumber({ claimed: 230, childNumber: 17 }), { ok: true, number: 230 });
assert.deepEqual(reorderNumber({ claimed: 230, childNumber: 17, shown: 230 }), { ok: true, number: 230 });
// Rows from before claims were recorded fall back to the kid's number.
assert.deepEqual(reorderNumber({ claimed: null, childNumber: 17, shown: 17 }), { ok: true, number: 17 });
assert.deepEqual(reorderNumber({ claimed: undefined, childNumber: 17 }), { ok: true, number: 17 });
// The card showed a number the buyer does not hold: stop before charging.
assert.deepEqual(reorderNumber({ claimed: 230, childNumber: 17, shown: 17 }), { ok: false, reason: 'mismatch', held: 230 });
assert.deepEqual(reorderNumber({ claimed: null, childNumber: 17, shown: 18 }), { ok: false, reason: 'mismatch', held: 17 });
// No number anywhere, or a nonsense one: never guess.
assert.deepEqual(reorderNumber({ claimed: null, childNumber: null }), { ok: false, reason: 'none' });
assert.deepEqual(reorderNumber({ claimed: 0, childNumber: -3 }), { ok: false, reason: 'none' });
assert.deepEqual(reorderNumber({ claimed: 2.5, childNumber: null }), { ok: false, reason: 'none' });
// A bad claimed value does not hide a good kid number.
assert.deepEqual(reorderNumber({ claimed: 0, childNumber: 17 }), { ok: true, number: 17 });

// A holder who went monthly: the Holder row has the claim (#70), the
// Active row is tied to the kid (#18) and has none. The number is 70 on
// either row, and the kid's own number is never offered.
assert.deepEqual(reorderNumber({ claimed: null, heldByBuyer: [70], childNumber: 18, shown: 70 }), { ok: true, number: 70 });
assert.deepEqual(reorderNumber({ claimed: null, heldByBuyer: [70], childNumber: 18, shown: 18 }), { ok: false, reason: 'mismatch', held: 70 });
assert.deepEqual(reorderNumber({ claimed: null, heldByBuyer: [70], childNumber: 18 }), { ok: true, number: 70 });
// A co-sponsor: tied to kid #17, no claim of their own, and #17 is
// someone else's. They never get the other person's number.
assert.deepEqual(
  reorderNumber({ claimed: null, heldByBuyer: [], childNumber: 17, childNumberClaimedByOther: true, shown: 17 }),
  { ok: false, reason: 'not-holder' }
);
// A co-sponsor who holds a number of their own is pointed at it.
assert.deepEqual(
  reorderNumber({ claimed: null, heldByBuyer: [50], childNumber: 17, childNumberClaimedByOther: true, shown: 17 }),
  { ok: false, reason: 'mismatch', held: 50 }
);
// Two numbers held: either one prints, on whichever row was posted.
assert.deepEqual(reorderNumber({ claimed: 70, heldByBuyer: [70, 230], childNumber: 18, shown: 230 }), { ok: true, number: 230 });
assert.deepEqual(reorderNumber({ claimed: null, heldByBuyer: [70, 230], childNumber: 18 }), { ok: false, reason: 'none' });
// The list can carry blanks and repeats.
assert.deepEqual(reorderNumber({ claimed: null, heldByBuyer: [null, 70, 70, undefined], childNumber: 18, shown: 70 }), { ok: true, number: 70 });

// The card on the kid page follows the same rule.
assert.equal(canReorderNumber({ pageNumber: 70, heldByViewer: [70], claimedByOther: false }), true);
assert.equal(canReorderNumber({ pageNumber: 18, heldByViewer: [70], claimedByOther: false }), false);
assert.equal(canReorderNumber({ pageNumber: 17, heldByViewer: [], claimedByOther: true }), false);
assert.equal(canReorderNumber({ pageNumber: 17, heldByViewer: [], claimedByOther: false }), true);
assert.equal(canReorderNumber({ pageNumber: 17, heldByViewer: [null, undefined], claimedByOther: false }), true);

// Only the "this checkout item already has its row" refusal is a retry.
const pg = (constraint_name: string | undefined, message = '') => Object.assign(new Error(message), { code: '23505', constraint_name });
assert.equal(isSessionRetryConflict(pg(SESSION_ITEM_INDEX)), true);
assert.equal(isSessionRetryConflict(pg('fulfillments_printful_number_uq')), false);
assert.equal(isSessionRetryConflict(pg(undefined, `duplicate key value violates unique constraint "${SESSION_ITEM_INDEX}"`)), true);
assert.equal(isSessionRetryConflict(pg(undefined, 'duplicate key value violates unique constraint "fulfillments_printful_number_uq"')), false);
// With no name at all, it is not assumed to be a retry: the alert fires.
assert.equal(isSessionRetryConflict(pg(undefined)), false);
assert.equal(isSessionRetryConflict(Object.assign(new Error('x'), { code: '23503', constraint_name: SESSION_ITEM_INDEX })), false);
assert.equal(isSessionRetryConflict(new Error('boom')), false);
assert.equal(isSessionRetryConflict(null), false);
assert.equal(isUniqueViolation(pg('fulfillments_printful_number_uq')), true);
assert.equal(isUniqueViolation(new Error('boom')), false);

console.log('reorder-number: ok');
